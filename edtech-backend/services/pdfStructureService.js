// Detects the chapter structure of a whole-subject PDF so the syllabus builder
// can populate itself from one uploaded textbook.
//
// Detection runs in tiers, best first, and this is the only module that touches
// pdfjs-dist. Tier 1 (implemented here) reads the PDF's own bookmark outline,
// which most published textbooks carry and which is exact. Later tiers (table
// of contents scan, AI) slot in behind the same detectStructure signature when
// the outline is absent. All the pure logic (page ranges, outline walking,
// import keys) lives in utils/chapterStructure.js.
//
// Limits: PDF_IMPORT_MAX_PAGES (default 1500) and PDF_IMPORT_TIMEOUT_MS
// (default 60000). Both are read per call so they can be tuned without a restart.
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

async function parse(buffer, { fileHash, loadDocument }, held) {
  let pdf;
  try {
    // pdfjs takes ownership of the array it is given, so hand it a copy.
    held.task = loadDocument(new Uint8Array(buffer));
    pdf = await held.task.promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new PdfReadError('password', 'The PDF is password protected');
    }
    throw new PdfReadError('corrupt', 'The file is not a readable PDF');
  }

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
  const chapters = fromOutline(outlineToChapters(outline, resolvePage), pageCount, fileHash);
  if (chapters.length) {
    return { pageCount, detectedBy: 'outline', confidence: 'high', warnings, chapters };
  }
  return { pageCount, detectedBy: 'none', confidence: 'low', warnings, chapters: [] };
}

/**
 * @param {Buffer} buffer
 * @param {object} options
 * @param {string} options.fileHash identity of the file, folded into import keys
 * @param {Function} [options.loadDocument] pdfjs getDocument stand-in (tests)
 * @param {object} [options.ai] reserved for the AI tier
 */
export async function detectStructure(
  buffer,
  { fileHash, loadDocument = defaultLoadDocument, ai } = {}, // eslint-disable-line no-unused-vars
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
  try {
    return await Promise.race([parse(buffer, { fileHash, loadDocument }, held), timeout]);
  } finally {
    clearTimeout(timer);
    await Promise.resolve(held.task?.destroy?.()).catch(() => {});
  }
}
