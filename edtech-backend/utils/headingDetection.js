import { normaliseTitle } from './chapterStructure.js';

// Everything that decides "what is a heading" lives here, over plain page text
// (PageText = { page, lines: [{ text, fontSize, yRatio }] }, yRatio 0 = top of
// the page). It never touches pdfjs, so the thresholds below can be tuned
// against real textbooks with hand-written inputs.

// A TOC sits in the front matter; scanning further would mistake a chapter's
// own "Exercises ..... 12" index or a back-of-book index for a contents page.
const TOC_SCAN_PAGES = 15;
// A handful of "text ..... number" lines is what separates a contents page
// from prose that happens to contain one trailing number.
const TOC_MIN_LINES = 5;
const TOC_LINE = /^(.+?)[.\s]{2,}(\d{1,4})$/;
// "1.1 Sub-topic ..... 3": a sub-entry. It is a topic, not a chapter.
const NUMBERED_SUBSECTION = /^\d+\.\d+\s+\S/;
const CHAPTER_OPENER = /^(chapter|unit|lesson)\s+\d+/i;
// A heading wider than this is a sentence that happens to be large.
const MAX_HEADING_LENGTH = 100;
// The first third of the page: a chapter title sits in the upper part; a large
// line lower down is a pull-quote, a figure caption or a footer.
const TOP_OF_PAGE = 0.33;
// A top-decile line must also be clearly bigger than body text, otherwise a
// document set in one size would make every line "the largest".
const BODY_SIZE_MARGIN = 1.2;

const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

const matchingLines = (page) =>
  page.lines.map((l) => TOC_LINE.exec(clean(l.text))).filter(Boolean);

/*
 * Reads a table of contents from the opening pages so a PDF with no outline
 * can still be split into chapters. Returns the printed page numbers, which
 * usually differ from PDF page positions (see calibrateOffset). Only the first
 * contents page is required to reach TOC_MIN_LINES; directly following pages
 * that also qualify are taken as its continuation, since long TOCs spill over.
 */
export function parseTableOfContents(pages) {
  const window = pages.slice(0, TOC_SCAN_PAGES);
  const first = window.findIndex((p) => matchingLines(p).length >= TOC_MIN_LINES);
  if (first === -1) return [];

  const entries = [];
  for (let i = first; i < window.length; i += 1) {
    const matches = matchingLines(window[i]);
    if (matches.length < TOC_MIN_LINES) break;
    for (const [, rawTitle, printed] of matches) {
      const title = clean(rawTitle).replace(/[.\s]+$/, '');
      if (!title || NUMBERED_SUBSECTION.test(title)) continue;
      entries.push({ title, printedPage: Number.parseInt(printed, 10) });
    }
  }
  return entries;
}

/*
 * A TOC prints "page 1" for a chapter that sits at PDF page 13, because of the
 * cover, preface and so on. The offset is found by locating the first entry's
 * title as a line of its own on some page; the TOC page itself cannot match
 * because its line carries the dot leader and number. Returns 0 when there is
 * no anchor, i.e. assume printed numbers are PDF positions.
 */
export function calibrateOffset(entries, pages) {
  const anchor = findFirstEntryPage(entries, pages);
  return anchor == null ? 0 : anchor - entries[0].printedPage;
}

/*
 * The PDF page where the first TOC entry's title stands as a line of its own,
 * or null. Exists separately so callers can tell "offset 0 because printed
 * numbers equal PDF pages" from "offset 0 because nothing could be anchored":
 * the second must not be reported with confidence. A title split over two
 * lines ("Chapter 1" / "Chemical Reactions") is not anchored.
 */
export function findFirstEntryPage(entries, pages) {
  const first = entries?.[0];
  if (!first) return null;
  const wanted = normaliseTitle(first.title);
  const hit = pages.find((p) => p.lines.some((l) => normaliseTitle(clean(l.text)) === wanted));
  return hit ? hit.page : null;
}

const percentile = (sortedValues, q) =>
  sortedValues[Math.min(sortedValues.length - 1, Math.floor(q * sortedValues.length))];

/*
 * Flags lines that look like chapter openers, for books with no usable TOC.
 * Level 1: "Chapter/Unit/Lesson N" by wording alone (strongest signal, any
 * size), or a line in the document's top font-size decile near the top of the
 * page. Level 2: "N.M Title". The position test is what keeps a large-print
 * footer or publisher name from becoming a chapter. A running header repeating
 * the same title on every page collapses to its first page.
 */
export function scanHeadings(pages) {
  const sizes = pages
    .flatMap((p) => p.lines.map((l) => l.fontSize))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const decile = sizes.length ? percentile(sizes, 0.9) : Infinity;
  const body = sizes.length ? percentile(sizes, 0.5) : Infinity;
  const bigEnough = (size) => size >= decile && size > body * BODY_SIZE_MARGIN;

  const headings = [];
  let lastLevelOne = null;
  for (const p of pages) {
    for (const l of p.lines) {
      const text = clean(l.text);
      if (!text || text.length > MAX_HEADING_LENGTH) continue;
      // A contents line ("Chapter 1 Metals ..... 5") is a pointer to a heading,
      // not a heading; on a TOC too short to parse it would otherwise become
      // a bogus chapter on the TOC page itself.
      if (TOC_LINE.test(text)) continue;
      let level = 0;
      if (CHAPTER_OPENER.test(text)) level = 1;
      else if (NUMBERED_SUBSECTION.test(text)) level = 2;
      else if (bigEnough(l.fontSize) && l.yRatio < TOP_OF_PAGE && /[A-Za-z]/.test(text)) level = 1;
      if (!level) continue;

      if (level === 1) {
        const key = normaliseTitle(text);
        if (key === lastLevelOne) continue;
        lastLevelOne = key;
      }
      headings.push({ title: text, page: p.page, level });
    }
  }
  return headings;
}

/*
 * Folds the flat heading list into chapters with topics. A level-2 heading
 * before any level 1 has no chapter to belong to and is dropped.
 */
export function headingsToChapters(headings) {
  const chapters = [];
  for (const h of headings) {
    if (h.level === 1) chapters.push({ title: h.title, pageStart: h.page, topics: [] });
    else if (chapters.length) chapters.at(-1).topics.push({ name: h.title, pageStart: h.page });
  }
  return chapters;
}
