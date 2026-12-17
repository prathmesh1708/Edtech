import { createHash } from 'node:crypto';

/*
 * Reduces a chapter title to a form that survives a new edition of the same
 * textbook: "Chapter 4: Metals and Non-metals" and "Unit 4 - Metals & Non-metals"
 * must come out identical, so a re-import lines up with last year's chapter
 * instead of creating a duplicate beside it.
 */
export function normaliseTitle(title) {
  return String(title ?? '')
    .toLowerCase()
    .replace(/^\s*(?:chapter|unit|lesson)\s*\d+\s*[:.\-–—]?\s*/, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
  const chapters = [];
  for (const node of outline || []) {
    const pageStart = resolvePage(node.dest);
    if (pageStart == null) continue;
    const topics = [];
    for (const child of node.items || []) {
      const topicStart = resolvePage(child.dest);
      if (topicStart == null) continue;
      topics.push({ name: child.title, pageStart: topicStart });
    }
    chapters.push({ title: node.title, pageStart, topics });
  }
  return chapters;
}
