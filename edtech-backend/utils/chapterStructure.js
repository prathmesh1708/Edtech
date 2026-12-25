import { createHash } from 'node:crypto';

/*
 * Reduces a chapter title to a form that survives a new edition of the same
 * textbook: "Chapter 4: Metals and Non-metals" and "Unit 4 - Metals & Non-metals"
 * must come out identical, so a re-import lines up with last year's chapter
 * instead of creating a duplicate beside it.
 */
export function normaliseTitle(title) {
  const clean = (text) =>
    text
      .toLowerCase()
      .replace(/&/g, ' and ')
      // Dots survive only between digits so sub-heading numbers (4.1) stay distinct.
      .replace(/(?<!\d)\.|\.(?!\d)|[^\p{L}\p{N}\s.]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const raw = String(title ?? '');
  // The keyword is always dropped, but only a whole number goes with it; "Chapter 4.1 Foo" keeps its 4.1.
  const stripped = clean(raw.replace(/^\s*(?:chapter|unit|lesson)\s*(?=\d)(?:\d+(?!\d|\.\d)\s*[:.\-–—]?\s*)?/i, ''));
  // A title that is only a prefix ("Unit 4") keeps it, so distinct entries never share an empty key.
  return stripped || clean(raw);
}

/*
 * Identity of an imported chapter within one source file. The ordinal exists
 * because a book can repeat a title (two "Exercise" chapters); without it
 * their keys would collide and the merge would fuse them into one.
 */
export function buildImportKey(fileHash, title, ordinal = 0) {
  return createHash('sha1')
    .update(`${fileHash}:${normaliseTitle(title)}:${ordinal}`)
    .digest('hex');
}

/*
 * Identity of a chapter across different source files, where the file hash
 * differs by definition. Only the normalised title is left to match on.
 */
export function buildMatchKey(title) {
  return normaliseTitle(title);
}

/*
 * Turns detected chapter start pages into inclusive page ranges. It is also
 * the safety net for untrusted input (AI output can be unsorted, out of range
 * or non-numeric): invalid and duplicate starts are dropped and the rest
 * sorted before each end is taken from the next start, so no range can be
 * inverted.
 */
export function computePageRanges(chapters, pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1) return [];
  const starts = [];
  const seen = new Set();
  for (const chapter of chapters) {
    const start = chapter?.pageStart;
    if (!Number.isInteger(start) || start < 1 || start > pageCount || seen.has(start)) continue;
    seen.add(start);
    starts.push(start);
  }
  starts.sort((a, b) => a - b);
  return starts.map((pageStart, i) => ({
    pageStart,
    pageEnd: i + 1 < starts.length ? starts[i + 1] - 1 : pageCount,
  }));
}

/*
 * Reads a PDF outline as a two-level structure: top-level entries become
 * chapters, their children become topics. Entries whose destination cannot be
 * resolved to a page are dropped so they never reach range computation.
 */
export function outlineToChapters(outline, resolvePage) {
  // An empty or missing bookmark title must still come out a string: `undefined`
  // would reach the form and fail the schema's `required` on the admin's next Save.
  const title = (node) => String(node.title ?? '').trim();
  const chapters = [];
  for (const node of outline || []) {
    // A malformed outline can hold a null entry, and the `parse()` call site does not
    // wrap this, so dereferencing one would be a 500 for the admin.
    if (!node) continue;
    const pageStart = resolvePage(node.dest);
    if (pageStart == null) continue;
    const topics = [];
    for (const child of node.items || []) {
      if (!child) continue;
      const topicStart = resolvePage(child.dest);
      if (topicStart == null) continue;
      topics.push({ name: title(child), pageStart: topicStart });
    }
    chapters.push({ title: title(node), pageStart, topics });
  }
  return chapters;
}

/*
 * Display title from a filename: "01-chemical-reactions.pdf" -> "Chemical
 * Reactions". This is the last-resort chapter name, shown to the admin. It is
 * NOT normaliseTitle, which lowercases and strips punctuation to *match*
 * titles and is never shown. A name that is only a number keeps it ("03.pdf"
 * -> "03") so a non-empty filename never yields an empty title.
 */
export function cleanFilenameTitle(filename) {
  const base = String(filename ?? '').replace(/\.[^./\\]*$/, '');
  const words = (text) =>
    text
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const stripped = words(base.replace(/^\s*\d+(?:[.\-_]\d+)*[\s._-]+/, ''));
  const title = stripped || words(base);
  return title.replace(/(^|\s)(\p{L})/gu, (_, gap, ch) => gap + ch.toUpperCase());
}
