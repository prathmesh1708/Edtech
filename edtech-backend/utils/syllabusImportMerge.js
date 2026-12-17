import { buildImportKey, buildMatchKey } from './chapterStructure.js';

/*
 * The no-overwrite guarantee of the PDF chapter import, as pure functions over
 * plain chapter arrays (no database, no HTTP, no PDF library — callers pass
 * lean/plain objects, never Mongoose documents).
 *
 * An admin will re-import: a corrected file, next year's edition, a second try
 * after a bad parse. Everything they built by hand has to survive that, and
 * there is no undo in the UI. These are the guarantees, and nothing in this
 * module may be changed in a way that breaks one of them:
 *
 *  1. A chapter, topic or resource with `source.kind === ''` was made by a
 *     human. It is never modified, never removed, never even offered for
 *     removal. It is copied through by reference.
 *  2. An `_id` is never constructed and never regenerated. Student progress is
 *     keyed on chapter `_id`; an updated chapter keeps the one it has, and a
 *     brand-new chapter gets its `_id` from Mongoose on save.
 *  3. Only resources whose `source.kind === 'pdf-import'` are replaced. Every
 *     other resource stays, in its original position in the array.
 *  4. Topics are a union: an existing topic is kept (a hand-added one with it),
 *     and only genuinely new detected topics are appended.
 *  5. `description` is written only when the existing one is empty.
 *  6. A chapter the new file no longer contains is kept, unless its match key
 *     is explicitly listed in `removeMissingKeys`.
 *  7. `applyImport` is idempotent: applying the same analysis twice deep-equals
 *     applying it once, so repeat imports cannot drift. That is why
 *     `source.importedAt` is only re-stamped when the row's `fileHash` actually
 *     changes — re-running the same import records nothing new.
 *
 * Matching is on `buildMatchKey` (the normalised title, deliberately
 * file-independent) so a new edition lines up with last year's chapters instead
 * of duplicating them.
 */

const IMPORT_KIND = 'pdf-import';

const isImported = (row) => row?.source?.kind === IMPORT_KIND;
// Anything without a source kind is a human's work, including rows that predate the field.
const isHandMade = (row) => !row?.source?.kind;

/*
 * The one resource an imported chapter carries: a pointer into the shared
 * whole-subject file, narrowed to this chapter's page range. Every chapter from
 * one import shares the same `url`, which is what lets a corrected file
 * re-point all of them in a single pass.
 */
function buildImportResource(title, incoming, file) {
  const { pageStart, pageEnd } = incoming;
  return {
    title: `${title} (pages ${pageStart}–${pageEnd})`,
    type: 'pdf',
    url: file.url,
    provider: '',
    duration: `${pageEnd - pageStart + 1} pages`,
    pageStart,
    pageEnd,
    source: { kind: IMPORT_KIND, importKey: incoming.importKey },
  };
}

// Provenance for a row this import owns. `importedAt` carries over while the row still
// comes from the same file, which is what makes a repeat import a no-op (guarantee 7).
function importSource({ importKey, file, detectedBy, previous, now }) {
  const sameFile = previous?.fileHash === file.fileHash;
  return {
    kind: IMPORT_KIND,
    importKey,
    fileHash: file.fileHash,
    detectedBy,
    importedAt: sameFile ? previous.importedAt ?? null : now,
  };
}

/*
 * Union of existing and detected topics. Existing topics keep their position,
 * their `_id`, their `completed` flag and their own resources; hand-made ones
 * are not touched at all. A detected topic whose key is already present (by a
 * hand-made topic too) is considered represented and is not appended, so a
 * re-import never grows a duplicate row.
 */
function mergeTopics(existingTopics, incomingTopics, ctx) {
  const ordinals = new Map();
  const nextOrdinal = (key) => {
    const ordinal = ordinals.get(key) ?? 0;
    ordinals.set(key, ordinal + 1);
    return ordinal;
  };

  const claimed = new Set();
  const merged = [];
  for (const topic of existingTopics || []) {
    claimed.add(buildMatchKey(topic.name));
    if (isHandMade(topic)) {
      merged.push(topic);
      continue;
    }
    merged.push({
      ...topic,
      source: importSource({
        importKey: buildImportKey(ctx.file.fileHash, topic.name, nextOrdinal(buildMatchKey(topic.name))),
        file: ctx.file,
        detectedBy: ctx.detectedBy,
        previous: topic.source,
        now: ctx.now,
      }),
    });
  }

  for (const topic of incomingTopics || []) {
    const key = buildMatchKey(topic.name);
    if (claimed.has(key)) continue;
    claimed.add(key);
    merged.push({
      name: topic.name,
      completed: false,
      resources: [],
      source: importSource({
        importKey: buildImportKey(ctx.file.fileHash, topic.name, nextOrdinal(key)),
        file: ctx.file,
        detectedBy: ctx.detectedBy,
        previous: null,
        now: ctx.now,
      }),
    });
  }
  return merged;
}

/*
 * Replaces the chapter's import-owned PDF pointer in place and leaves every
 * other resource exactly where it was. A second import-owned resource would be
 * a leftover from an older run of this same code and is dropped rather than
 * accumulated; hand-added resources are never candidates for either.
 */
function mergeResources(existingResources, refreshed) {
  const merged = [];
  let replaced = false;
  for (const resource of existingResources || []) {
    if (!isImported(resource)) {
      merged.push(resource);
      continue;
    }
    if (replaced) continue;
    merged.push({ ...resource, ...refreshed });
    replaced = true;
  }
  if (!replaced) merged.push(refreshed);
  return merged;
}

function updateChapter(existing, incoming, ctx) {
  // The existing title wins: it may be an admin's tidied version of the detected one,
  // and the match key is identical either way.
  const title = existing.title;
  return {
    ...existing,
    description: existing.description ? existing.description : incoming.description || '',
    topics: mergeTopics(existing.topics, incoming.topics, ctx),
    resources: mergeResources(existing.resources, buildImportResource(title, incoming, ctx.file)),
    source: importSource({
      importKey: incoming.importKey,
      file: ctx.file,
      detectedBy: ctx.detectedBy,
      previous: existing.source,
      now: ctx.now,
    }),
  };
}

function createChapter(incoming, ctx) {
  // No `_id` key at all: Mongoose assigns one on save (guarantee 2).
  return {
    title: incoming.title,
    description: incoming.description || '',
    progress: 0,
    topics: mergeTopics([], incoming.topics, ctx),
    resources: [buildImportResource(incoming.title, incoming, ctx.file)],
    source: importSource({
      importKey: incoming.importKey,
      file: ctx.file,
      detectedBy: ctx.detectedBy,
      previous: null,
      now: ctx.now,
    }),
  };
}

/*
 * Sorts every existing chapter and every detected chapter into exactly one of
 * four buckets, without changing anything. This is what the review screen shows
 * the admin before they commit to an import.
 *
 * `updates[].keptResourceCount` is how many of the existing chapter's resources
 * the merge will carry over untouched — the number the UI uses to promise "your
 * N attachments stay".
 */
export function classifyImport(existingChapters, analysis) {
  const untouched = [];
  // Queues per match key: a book may repeat a title, and the second detected copy
  // must pair with the second existing copy instead of fusing into the first.
  const available = new Map();
  const claimedByHand = new Set();

  for (const chapter of existingChapters || []) {
    const key = buildMatchKey(chapter.title);
    if (isHandMade(chapter)) {
      untouched.push(chapter);
      claimedByHand.add(key);
      continue;
    }
    if (!available.has(key)) available.set(key, []);
    available.get(key).push(chapter);
  }

  const updates = [];
  const newChapters = [];
  for (const incoming of analysis?.chapters || []) {
    const key = buildMatchKey(incoming.title);
    const queue = available.get(key);
    if (queue?.length) {
      const existing = queue.shift();
      updates.push({
        existing,
        incoming,
        keptResourceCount: (existing.resources || []).filter((r) => !isImported(r)).length,
      });
      continue;
    }
    // A hand-made chapter already owns this title. It is not ours to update, and
    // appending a second chapter with the same title would duplicate it, so the
    // detected chapter is dropped.
    if (claimedByHand.has(key)) continue;
    newChapters.push(incoming);
  }

  const matched = new Set(updates.map((u) => u.existing));
  const missing = (existingChapters || []).filter((c) => !isHandMade(c) && !matched.has(c));

  return { newChapters, updates, missing, untouched };
}

/*
 * Produces the merged `chapters[]` the admin's form is populated with. Reads
 * only; the input arrays and every hand-made row inside them come out
 * unmodified. `file` is `{ url, fileHash, filename }` (the caller passes
 * `analysis.file`), and `removeMissingKeys` holds the `buildMatchKey` of each
 * no-longer-detected chapter the admin explicitly ticked for removal.
 */
export function applyImport(existingChapters, analysis, { file, removeMissingKeys = [] } = {}) {
  const ctx = { file, detectedBy: analysis?.detectedBy || '', now: new Date() };
  const { updates, missing, newChapters } = classifyImport(existingChapters, analysis);

  const incomingFor = new Map(updates.map((u) => [u.existing, u.incoming]));
  const missingSet = new Set(missing);
  const toRemove = new Set(removeMissingKeys);

  const merged = [];
  for (const chapter of existingChapters || []) {
    const incoming = incomingFor.get(chapter);
    if (incoming) {
      merged.push(updateChapter(chapter, incoming, ctx));
      continue;
    }
    // Missing chapters are kept unless ticked; hand-made chapters are never in
    // `missing`, so no key can remove one.
    if (missingSet.has(chapter) && toRemove.has(buildMatchKey(chapter.title))) continue;
    merged.push(chapter);
  }

  const appended = [...newChapters].sort((a, b) => a.pageStart - b.pageStart);
  for (const incoming of appended) merged.push(createChapter(incoming, ctx));
  return merged;
}
