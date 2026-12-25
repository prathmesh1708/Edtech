// Detects the chapter structure of a whole-subject PDF so the syllabus builder
// can populate itself from one uploaded textbook.
//
// Detection runs in four tiers, best first, and this is the only module that
// touches pdfjs-dist. A tier is only tried when the ones above it found fewer
// than two chapters:
//   1. outline  - the PDF's own bookmarks; most published textbooks carry them
//                 and they are exact.
//   2. toc      - the printed table of contents, else a scan for chapter
//                 headings. Page text is read here and handed as plain PageText
//                 to utils/headingDetection.js, which decides what is a heading.
//   3. ai       - Gemini reads the page text. Only a fallback: nothing above
//                 requires it, it is skipped when no client is configured, and
//                 it runs on its own time budget outside the PDF-read timeout.
//   4. none     - the honest outcome (scanned book, AI unavailable or failed):
//                 no chapters and a warning, never an error, so the admin can
//                 build chapters by hand with the PDF still attached.
//
// A second entry point, readChapterTitle, serves the folder import, where each
// PDF is already one chapter: it reads a single title from inside the file
// (first bookmark, else the biggest heading on page 1) and shares this file's
// loader, timeout and cleanup. Both entry points live here because they need
// the private page-text reader and must release the document the same way.
// All the pure logic (page ranges, outline walking, import keys) lives in
// utils/chapterStructure.js.
//
// Limits: PDF_IMPORT_MAX_PAGES (default 1500), PDF_IMPORT_TIMEOUT_MS (default
// 60000, covers reading the PDF) and PDF_IMPORT_AI_TIMEOUT_MS (default 45000,
// covers the Gemini call only). All are read per call so they can be tuned
// without a restart.
//
// pdfjs-dist is loaded from its legacy build: the default build assumes a
// browser and fails under Node.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  buildImportKey,
  computePageRanges,
  normaliseTitle,
  outlineToChapters,
} from '../utils/chapterStructure.js';
import { GeminiError, generateJson, isGeminiConfigured } from './geminiService.js';
import {
  calibrateOffset,
  findFirstEntryPage,
  headingsToChapters,
  parseTableOfContents,
  scanHeadings,
} from '../utils/headingDetection.js';

export class PdfReadError extends Error {
  /**
   * @param {'password'|'corrupt'|'too-large'|'timeout'} reason
   *   password  - the PDF is encrypted and needs a password we do not have
   *   corrupt   - the bytes are not a readable PDF (not a PDF, or damaged)
   *   too-large - the page count exceeds PDF_IMPORT_MAX_PAGES; split the file
   *   timeout   - parsing outlasted PDF_IMPORT_TIMEOUT_MS; the file may be fine,
   *               so retrying or a smaller file can help, but page count is not
   *               the cause
   */
  constructor(reason, message) {
    super(message);
    this.name = 'PdfReadError';
    this.reason = reason;
  }
}

const envInt = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const defaultLoadDocument = (data) =>
  getDocument({ data, useSystemFonts: false, verbosity: 0 });

// Resolves every bookmark destination up front (pdfjs does it asynchronously,
// outlineToChapters wants a synchronous lookup). Unresolvable ones are absent.
async function buildPageLookup(pdf, outline) {
  const dests = new Set();
  for (const node of outline || []) {
    dests.add(node.dest);
    for (const child of node.items || []) dests.add(child.dest);
  }
  const pages = new Map();
  await Promise.all(
    [...dests].map(async (dest) => {
      if (!dest) return;
      try {
        const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
        if (!Array.isArray(explicit) || explicit[0] == null) return;
        const target = explicit[0];
        const index = typeof target === 'object' ? await pdf.getPageIndex(target) : target;
        if (Number.isInteger(index)) pages.set(dest, index + 1);
      } catch {
        // A broken bookmark must not sink the import; it is simply skipped.
      }
    }),
  );
  return (dest) => pages.get(dest) ?? null;
}

// Lines closer than this in y (PDF points) are one line of text; text items on
// the same baseline differ by rounding, not by design.
const SAME_LINE_TOLERANCE = 2;
// Extraction is CPU-bound and synchronous per page; yielding keeps the timeout
// timer and other requests alive on a large book.
const YIELD_EVERY_PAGES = 25;

// Groups pdfjs text items into lines: { text, fontSize, yRatio } with yRatio 0
// at the top of the page and fontSize the largest item on the line.
async function extractPageText(pdf) {
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const height = page.getViewport({ scale: 1 }).height;
    const { items } = await page.getTextContent();
    const rows = [];
    for (const item of items) {
      if (typeof item.str !== 'string' || !item.str.trim()) continue;
      const [, , , d, x, y] = item.transform;
      const size = Math.abs(item.height || d) || 0;
      const row = rows.find((r) => Math.abs(r.y - y) <= SAME_LINE_TOLERANCE);
      if (row) {
        row.parts.push({ x, str: item.str });
        row.fontSize = Math.max(row.fontSize, size);
      } else {
        rows.push({ y, fontSize: size, parts: [{ x, str: item.str }] });
      }
    }
    rows.sort((a, b) => b.y - a.y);
    pages.push({
      page: n,
      lines: rows.map((r) => ({
        text: r.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(' '),
        fontSize: r.fontSize,
        yRatio: height > 0 ? Math.min(1, Math.max(0, 1 - r.y / height)) : 0.5,
      })),
    });
    if (n % YIELD_EVERY_PAGES === 0) await new Promise((resolve) => setImmediate(resolve));
    page.cleanup?.();
  }
  return pages;
}

// Tier 2. The TOC gives printed page numbers; the offset turns them into PDF
// pages. Fewer than two chapters from it means the TOC was missing or
// unusable, so the heading scan gets a turn. If the TOC found one chapter and
// the scan found more, the two disagree, which lowers confidence.
function fromTextStructure(pages) {
  const entries = parseTableOfContents(pages);
  const offset = calibrateOffset(entries, pages);
  const tocChapters = entries.map((e) => ({
    title: e.title,
    pageStart: e.printedPage + offset,
    topics: [],
  }));
  const warnings = [];
  const validToc = tocChapters.filter((c) => c.pageStart >= 1 && c.pageStart <= pages.length);
  if (validToc.length >= 2) {
    // Offset 0 from an unanchored TOC is a guess; do not present it as medium.
    if (findFirstEntryPage(entries, pages) == null) {
      warnings.push('Chapter page numbers come from the table of contents and may be off');
      return { chapters: validToc, confidence: 'low', warnings };
    }
    return { chapters: validToc, confidence: 'medium', warnings };
  }

  const scanned = headingsToChapters(scanHeadings(pages));
  if (scanned.length < 2) return { chapters: [], confidence: 'low', warnings };
  if (validToc.length > 0) {
    warnings.push('The table of contents and the page headings disagree about the chapters');
    return { chapters: scanned, confidence: 'low', warnings };
  }
  return { chapters: scanned, confidence: 'medium', warnings };
}

function fromOutline(chapters, pageCount, fileHash) {
  const ranges = computePageRanges(chapters, pageCount);
  const byStart = new Map();
  for (const chapter of chapters) {
    if (!byStart.has(chapter.pageStart)) byStart.set(chapter.pageStart, chapter);
  }
  const seenTitles = new Map();
  return ranges.map(({ pageStart, pageEnd }) => {
    const { title, topics } = byStart.get(pageStart);
    const key = normaliseTitle(title);
    const ordinal = seenTitles.get(key) ?? 0;
    seenTitles.set(key, ordinal + 1);
    return {
      title,
      pageStart,
      pageEnd,
      importKey: buildImportKey(fileHash, title, ordinal),
      topics: topics.filter((t) => t.pageStart >= 1 && t.pageStart <= pageCount),
    };
  });
}

const AI_FULL_TEXT_PAGES = 20;
const AI_SNIPPET_CHARS = 200;

const AI_SYSTEM_INSTRUCTION =
  'You read the text of a textbook PDF and list its chapters. Each page is prefixed [page N], ' +
  'where N is the 1-based PDF page number, not the number printed on the page. ' +
  'Return only real chapters, in book order, each with the PDF page where it starts and, ' +
  'when clear, its main topics with their start pages. Do not invent chapters.';

const AI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    chapters: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          startPage: { type: 'INTEGER' },
          topics: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: { name: { type: 'STRING' }, startPage: { type: 'INTEGER' } },
              required: ['name', 'startPage'],
            },
          },
        },
        required: ['title', 'startPage'],
      },
    },
  },
  required: ['chapters'],
};

// The front of a book holds the contents and the first chapters, so those pages
// go in whole; the rest only need enough text to recognise a chapter opening.
function buildAiPrompt(pages) {
  return pages
    .map(({ page, lines }) => {
      const text = lines.map((l) => l.text).join('\n');
      return `[page ${page}]\n${page <= AI_FULL_TEXT_PAGES ? text : text.slice(0, AI_SNIPPET_CHARS)}`;
    })
    .join('\n\n');
}

// Models return page numbers that are out of range, fractional, or not numbers
// at all. A start page is clamped into the document rather than dropped, so a
// chapter the model placed badly still reaches the admin; an entry with no
// usable number or title is discarded.
const clampPage = (value, pageCount) => {
  const n = Number(value);
  if (value == null || value === '' || !Number.isFinite(n)) return null;
  return Math.min(pageCount, Math.max(1, Math.trunc(n)));
};

function sanitiseAiChapters(raw, pageCount) {
  if (!Array.isArray(raw?.chapters)) return [];
  const chapters = [];
  for (const entry of raw.chapters) {
    const title = typeof entry?.title === 'string' ? entry.title.trim() : '';
    const pageStart = clampPage(entry?.startPage, pageCount);
    if (!title || pageStart == null) continue;
    const topics = [];
    for (const topic of Array.isArray(entry.topics) ? entry.topics : []) {
      const name = typeof topic?.name === 'string' ? topic.name.trim() : '';
      const topicStart = clampPage(topic?.startPage, pageCount);
      if (name && topicStart != null) topics.push({ name, pageStart: topicStart });
    }
    chapters.push({ title, pageStart, topics });
  }
  return chapters;
}

// Tier 3. Returns { chapters } on success, or { warning } when AI could not
// help. Only the Gemini call is guarded; sanitising its answer is our logic.
async function fromAi(ai, pages, pageCount, fileHash) {
  let raw;
  let timer;
  // The AI call has its own budget, shorter than Gemini's own abort, so a slow
  // model degrades to tier 4 instead of hanging the request.
  const budget = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new GeminiError('TIMEOUT')),
      envInt('PDF_IMPORT_AI_TIMEOUT_MS', 45000),
    );
  });
  try {
    raw = await Promise.race([
      ai({
        systemInstruction: AI_SYSTEM_INSTRUCTION,
        prompt: buildAiPrompt(pages),
        responseSchema: AI_RESPONSE_SCHEMA,
      }),
      budget,
    ]);
  } catch (err) {
    if (!(err instanceof GeminiError)) throw err;
    console.error('AI chapter detection failed:', err);
    return { warning: `AI chapter detection was unavailable (${err.kind}). Add chapters manually.` };
  } finally {
    clearTimeout(timer);
  }
  const chapters = fromOutline(sanitiseAiChapters(raw, pageCount), pageCount, fileHash);
  if (chapters.length < 2) return { warning: 'AI could not find chapters in this PDF. Add chapters manually.' };
  return { chapters };
}

// Loads the document, mapping every failure to a PdfReadError. The loading task
// goes into `held` so the caller can destroy it on every exit.
async function openDocument(buffer, loadDocument, held) {
  try {
    // pdfjs takes ownership of the array it is given, so hand it a copy.
    held.task = loadDocument(new Uint8Array(buffer));
    return await held.task.promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new PdfReadError('password', 'The PDF is password protected');
    }
    throw new PdfReadError('corrupt', 'The file is not a readable PDF');
  }
}

async function parse(buffer, { fileHash, loadDocument, ai }, held) {
  const pdf = await openDocument(buffer, loadDocument, held);

  const pageCount = pdf.numPages;
  if (pageCount > envInt('PDF_IMPORT_MAX_PAGES', 1500)) {
    throw new PdfReadError('too-large', `The PDF has ${pageCount} pages, over the import limit`);
  }

  const warnings = [];
  let outline = null;
  try {
    outline = await pdf.getOutline();
  } catch {
    warnings.push('The PDF outline could not be read');
  }

  const resolvePage = await buildPageLookup(pdf, outline);
  const outlineChapters = fromOutline(outlineToChapters(outline, resolvePage), pageCount, fileHash);
  const outlineResult = outlineChapters.length
    ? { pageCount, detectedBy: 'outline', confidence: 'high', warnings, chapters: outlineChapters }
    : { pageCount, detectedBy: 'none', confidence: 'low', warnings, chapters: [] };
  if (outlineChapters.length >= 2) return outlineResult;

  let pages;
  try {
    pages = await extractPageText(pdf);
  } catch (err) {
    // Unreadable page text must not sink an import that tier 1 can still answer.
    // Only extraction is guarded: a bug in the heuristics should surface.
    console.error('PDF text extraction failed:', err);
    return { ...outlineResult, warnings: [...warnings, 'The PDF text could not be read'] };
  }
  const text = fromTextStructure(pages);
  const textChapters = fromOutline(text.chapters, pageCount, fileHash);
  if (textChapters.length >= 2) {
    return {
      pageCount,
      detectedBy: 'toc',
      confidence: text.confidence,
      warnings: [...warnings, ...text.warnings],
      chapters: textChapters,
    };
  }

  // Tier 4. A scan has no text layer, so there is nothing to send to AI either.
  if (!pages.some((p) => p.lines.length > 0)) {
    return {
      ...outlineResult,
      warnings: [
        ...warnings,
        'The PDF has no extractable text (it may be a scan). Add chapters manually; the PDF stays attached.',
      ],
    };
  }
  if (!ai) {
    return {
      ...outlineResult,
      warnings: [...warnings, 'No chapters were detected. Add chapters manually; the PDF stays attached.'],
    };
  }
  // Handed back rather than run here: the caller releases the PDF and stops the
  // read timeout first, so the AI call is governed only by its own budget.
  //
  // The gate is "fewer than two chapters", so a lone outline chapter is replaced
  // by the AI result when the AI succeeds. One chapter is not a book structure
  // (usually a title bookmark), and keeping it would pin the admin to a
  // one-chapter import; the cost is that a genuinely single-chapter PDF can be
  // overwritten, which the low confidence and warning make visible.
  return {
    runAi: async () => {
      const aiResult = await fromAi(ai, pages, pageCount, fileHash);
      if (aiResult.chapters) {
        return {
          pageCount,
          detectedBy: 'ai',
          confidence: 'low',
          warnings: [...warnings, 'Chapters were suggested by AI; check them before saving'],
          chapters: aiResult.chapters,
        };
      }
      return { ...outlineResult, warnings: [...warnings, aiResult.warning] };
    },
  };
}

/**
 * @param {Buffer} buffer
 * @param {object} options
 * @param {string} options.fileHash identity of the file, folded into import keys
 * @param {Function} [options.loadDocument] pdfjs getDocument stand-in (tests)
 * @param {Function|null} [options.ai] generateJson stand-in. Defaults to the real
 *   Gemini client when it is configured, else null, which skips tier 3.
 */
export async function detectStructure(
  buffer,
  { fileHash, loadDocument = defaultLoadDocument, ai = isGeminiConfigured() ? generateJson : null } = {},
) {
  const timeoutMs = envInt('PDF_IMPORT_TIMEOUT_MS', 60000);
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new PdfReadError('timeout', 'Reading the PDF took too long')),
      timeoutMs,
    );
  });
  // Held out here so every exit (success, error, timeout) can release it.
  const held = { task: null };
  let parsed;
  try {
    parsed = await Promise.race([parse(buffer, { fileHash, loadDocument, ai }, held), timeout]);
  } finally {
    clearTimeout(timer);
    await Promise.resolve(held.task?.destroy?.()).catch(() => {});
  }
  return typeof parsed.runAi === 'function' ? parsed.runAi() : parsed;
}

/*
 * Topics of a PDF that is one chapter, read from its own headings.
 *
 * The preferred signal is the numbered subsection ("3.1 Rusting"), which is
 * unambiguous. Failing that, the chapter-level headings AFTER the first are
 * used: in a single-chapter file the first one is the chapter's own title, and
 * the rest are its sections set in the same large type. A file with exactly one
 * level-1 heading and no numbered subsections therefore yields no topics, which
 * is the honest answer rather than a list of one.
 */
const MAX_CHAPTER_TOPICS = 200;

export function topicsFromHeadings(headings, pageCount) {
  const level2 = headings.filter((h) => h.level === 2);
  const source = level2.length ? level2 : headings.filter((h) => h.level === 1).slice(1);

  const seen = new Set();
  const topics = [];
  for (const h of source) {
    const name = String(h.title ?? '').trim();
    const key = normaliseTitle(name);
    // A running section header repeats on every page it spans; the first
    // occurrence is the topic and the rest are the same topic seen again.
    if (!key || seen.has(key)) continue;
    if (!Number.isInteger(h.page) || h.page < 1 || h.page > pageCount) continue;
    seen.add(key);
    topics.push({ name, pageStart: h.page });
    if (topics.length >= MAX_CHAPTER_TOPICS) break;
  }

  topics.sort((a, b) => a.pageStart - b.pageStart);
  // Each topic runs to the page before the next topic that starts later, so two
  // topics beginning on one page both get that page rather than an empty range.
  return topics.map((t, i) => {
    const next = topics.slice(i + 1).find((n) => n.pageStart > t.pageStart);
    return { ...t, pageEnd: next ? next.pageStart - 1 : pageCount };
  });
}

/**
 * Reads a one-chapter PDF: its title, and the topics inside it.
 *
 * Title: its first top-level bookmark, else the first chapter-level heading in
 * the top third of page 1, else ''. Topics: that bookmark's children, else the
 * headings found by scanning the file. Unreadable outline or page text costs
 * only the title and the topics; an unreadable file rejects with PdfReadError,
 * as in detectStructure.
 *
 * @param {Buffer} buffer
 * @param {{ loadDocument?: Function }} [options]
 * @returns {Promise<{ title: string, titleSource: 'outline'|'heading'|'', pageCount: number,
 *   topics: {name: string, pageStart: number, pageEnd: number}[],
 *   topicsSource: 'outline'|'headings'|'' }>}
 */
export async function readChapterTitle(buffer, { loadDocument = defaultLoadDocument } = {}) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new PdfReadError('timeout', 'Reading the PDF took too long')),
      envInt('PDF_IMPORT_TIMEOUT_MS', 60000),
    );
  });
  const held = { task: null };
  const read = async () => {
    const pdf = await openDocument(buffer, loadDocument, held);
    const pageCount = pdf.numPages;
    // Scanning every page for topics makes the page limit matter here too; a
    // chapter over it is a book that was never split, which is worth saying.
    if (pageCount > envInt('PDF_IMPORT_MAX_PAGES', 1500)) {
      throw new PdfReadError('too-large', `The PDF has ${pageCount} pages, over the import limit`);
    }

    const outline = await pdf.getOutline().catch(() => null);
    const top = (outline || []).find((node) => String(node?.title ?? '').trim());
    let title = top ? String(top.title).trim() : '';
    let titleSource = title ? 'outline' : '';
    let topics = [];
    let topicsSource = '';

    if (top?.items?.length) {
      const resolvePage = await buildPageLookup(pdf, [top]);
      topics = topicsFromHeadings(
        top.items
          .map((child) => ({ title: String(child?.title ?? '').trim(), page: resolvePage(child.dest), level: 2 }))
          .filter((h) => h.title && h.page != null),
        pageCount,
      );
      if (topics.length) topicsSource = 'outline';
    }

    // Page text is only needed for what the outline did not answer, and reading
    // one page is far cheaper than reading the book, so a file that gave up its
    // topics but not its title pays for page 1 alone.
    if (!title || !topics.length) {
      try {
        const pages = await extractPageText(
          topics.length ? { numPages: 1, getPage: (n) => pdf.getPage(n) } : pdf,
        );
        const headings = scanHeadings(pages);
        if (!title) {
          const heading = headings.find((h) => h.level === 1);
          if (heading) {
            title = heading.title;
            titleSource = 'heading';
          }
        }
        if (!topics.length) {
          topics = topicsFromHeadings(headings, pageCount);
          if (topics.length) topicsSource = 'headings';
        }
      } catch (err) {
        console.error('PDF title text extraction failed:', err);
      }
    }

    return { title, titleSource, pageCount, topics, topicsSource };
  };
  try {
    return await Promise.race([read(), timeout]);
  } finally {
    clearTimeout(timer);
    await Promise.resolve(held.task?.destroy?.()).catch(() => {});
  }
}
