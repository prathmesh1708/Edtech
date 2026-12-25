import { buildImportKey, buildMatchKey } from './chapterStructure.js';
import { categoryOf } from './resourceCategory.js';
import { isStarterChapter, liftQuestionTopics } from './chapterCleanup.js';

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
 *  8. When a detected chapter collides with a hand-made chapter of the same
 *     match key, the detected chapter is dropped: updating would break (1) and
 *     appending would leave two same-titled chapters in the student's view. A
 *     silent drop would read as a broken import, so `classifyImport` reports
 *     every one of them in `skippedHandMade` for the review panel to explain.
 *  9. Renaming an imported chapter costs nothing. "The existing title wins on
 *     update" (see `updateChapter`) means the stored title drifts away from the
 *     PDF's, so title matching alone would report the admin's chapter as gone
 *     and append a duplicate next to it on the very next re-import.
 * 10. A chapter's question PDFs are separate from its one chapter PDF. Each incoming
 *     question file refreshes its own earlier copy or is appended; none is ever
 *     dropped, and refreshing the chapter PDF never touches them.
 *
 * Two deliberate exceptions, both for leftovers of older versions of this app and both
 * defined narrowly in chapterCleanup.js: the untouched starter chapter the admin form
 * used to add is dropped once real chapters arrive (to 1; reported in `placeholders`),
 * and an import-owned topic that only held a question PDF becomes a question PDF (to 4).
 *
 * Matching therefore pairs on the stored `source.importKey` first — re-importing
 * the same file produces a byte-identical key, which survives a rename (9) — and
 * only then falls back to `buildMatchKey` (the normalised title, deliberately
 * file-independent) so a new edition, whose hashes all differ, lines up with last
 * year's chapters instead of duplicating them.
 */

const IMPORT_KIND = 'pdf-import';

// The only predicate in this module, deliberately: a row is this import's to rewrite
// only if it says so exactly. Everything else — a hand-made row, a legacy row saved
// before `source` existed, a row carrying some kind a later feature invents — is left
// alone. There is no `isHandMade` counterpart, because a looser "not hand-made" test
// would quietly hand unknown kinds to the import.
const isImported = (row) => row?.source?.kind === IMPORT_KIND;

/*
 * The one resource an imported chapter carries: a pointer into the shared
 * whole-subject file, narrowed to this chapter's page range. Every chapter from
 * one import shares the same `url`, which is what lets a corrected file
 * re-point all of them in a single pass.
 */
function buildImportResource(title, incoming, file) {
  // A folder-imported chapter whose sub-folder held no PDF of its own is a
  // container for its topics, not a document. It gets no resource rather than a
  // pointer to nothing.
  if (!file?.url) return null;

  const { pageStart, pageEnd } = incoming;
  // A page range means "a slice of a shared book"; its absence means "this whole
  // file is the chapter", which is what a folder import produces. Labelling the
  // latter "(pages 1–22)" would be a lie about where the chapter sits.
  const sliced = Number.isInteger(pageStart) && Number.isInteger(pageEnd);
  const pages = sliced ? pageEnd - pageStart + 1 : file.pageCount;

  return {
    title: sliced ? `${title} (pages ${pageStart}–${pageEnd})` : title,
    type: 'pdf',
    category: 'chapter',
    url: file.url,
    provider: '',
    duration: Number.isInteger(pages) ? `${pages} pages` : '',
    pageStart: sliced ? pageStart : null,
    pageEnd: sliced ? pageEnd : null,
    source: { kind: IMPORT_KIND, importKey: incoming.importKey },
  };
}

// Provenance for a row this import owns.
//
// `importedAt` means "when this row's current source file was imported" — not "when
// applyImport last ran over it", which the name might suggest. It carries over unchanged
// while the row still comes from the same file (same `fileHash`) and is only re-stamped
// when the file behind the row actually changes. That is deliberate: a fresh timestamp on
// every apply would make a repeat import differ from the first by milliseconds and break
// the idempotency guarantee (7), and re-running the same import genuinely records nothing
// new about where the row came from.
function importSource({ importKey, file, detectedBy, previous, now }) {
  // Normalise BOTH sides. A container chapter stores '' while its incoming file is
  // undefined, and comparing those un-normalised re-stamped importedAt on every
  // single apply — the drift guarantee 7 forbids.
  const sameFile = (previous?.fileHash ?? '') === (file?.fileHash ?? '');
  return {
    kind: IMPORT_KIND,
    importKey,
    fileHash: file?.fileHash ?? '',
    detectedBy,
    // Optional chaining on `previous` too: with no previous row and no file hash,
    // `undefined === undefined` makes `sameFile` true, and a bare `previous.` would
    // turn that into a crash instead of the correct null.
    importedAt: sameFile ? previous?.importedAt ?? null : now,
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
  // A folder import gives each topic its own PDF; a single-PDF import gives none.
  // Looking the incoming topic up by match key lets an existing row be refreshed
  // against the file it now corresponds to.
  const incomingByKey = new Map();
  for (const topic of incomingTopics || []) {
    const key = buildMatchKey(topic.name);
    if (!incomingByKey.has(key)) incomingByKey.set(key, topic);
  }
  const ownFileOf = (topic) => topic?.file ?? null;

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
    // Only rows this import owns are rewritten; a hand-made one — or one carrying some
    // future kind we do not recognise — is passed through by reference.
    if (!isImported(topic)) {
      merged.push(topic);
      continue;
    }
    // The spread is load-bearing: it carries the topic's `_id`, its `completed` flag and
    // any resources an admin attached to it. Rebuilding the row here would wipe student
    // progress. Only `source` is refreshed.
    const key = buildMatchKey(topic.name);
    const match = incomingByKey.get(key);
    const ownFile = ownFileOf(match);
    merged.push({
      ...topic,
      resources: mergeResources(topic.resources, buildImportResource(topic.name, match ?? {}, ownFile), {
        keepCategory: true,
      }),
      source: importSource({
        importKey: buildImportKey((ownFile ?? ctx.file)?.fileHash ?? '', topic.name, nextOrdinal(key)),
        file: ownFile ?? ctx.file,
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
    const ownFile = ownFileOf(topic);
    const resource = buildImportResource(topic.name, topic, ownFile);
    merged.push({
      name: topic.name,
      completed: false,
      resources: resource ? [resource] : [],
      source: importSource({
        importKey: buildImportKey((ownFile ?? ctx.file)?.fileHash ?? '', topic.name, nextOrdinal(key)),
        file: ownFile ?? ctx.file,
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
 *
 * `isCandidate` narrows which import-owned rows count as that pointer. `keepCategory`
 * preserves a category the admin set on a topic's file.
 */
function mergeResources(existingResources, refreshed, { isCandidate = () => true, keepCategory = false } = {}) {
  // Nothing to point at: keep every existing resource exactly as it is rather
  // than dropping the import-owned one for a replacement that does not exist.
  if (!refreshed) return [...(existingResources || [])];

  const merged = [];
  let replaced = false;
  for (const resource of existingResources || []) {
    if (!isImported(resource) || !isCandidate(resource)) {
      merged.push(resource);
      continue;
    }
    if (replaced) continue;
    merged.push({
      ...resource,
      ...refreshed,
      category: (keepCategory && resource.category) || refreshed.category,
    });
    replaced = true;
  }
  if (!replaced) merged.push(refreshed);
  return merged;
}

/*
 * Refreshes or appends the chapter's question PDFs. Each incoming file pairs with its
 * earlier copy by importKey (the same file) and then by title (a corrected file), in two
 * passes so a title match cannot take a row another file owns by key. The stored title
 * wins, as it does for chapters. Existing question PDFs that pair with nothing stay.
 */
function mergeQuestions(resources, questions) {
  const merged = [...resources];
  const taken = new Set();
  const find = (matches) =>
    merged.findIndex((r, i) => !taken.has(i) && isImported(r) && categoryOf(r) === 'question' && matches(r));

  const incoming = (questions || [])
    .filter((q) => q?.file?.url)
    .map((q) => {
      const title = String(q.title || '').trim() || 'Questions';
      return {
        ...buildImportResource(title, { importKey: buildImportKey(q.file.fileHash ?? '', title) }, q.file),
        category: 'question',
      };
    });
  const refresh = (at, resource) => {
    taken.add(at);
    merged[at] = { ...merged[at], ...resource, title: merged[at].title || resource.title };
  };

  const unpaired = incoming.filter((resource) => {
    const at = find((r) => r.source.importKey === resource.source.importKey);
    if (at >= 0) refresh(at, resource);
    return at < 0;
  });
  for (const resource of unpaired) {
    const at = find((r) => buildMatchKey(r.title) === buildMatchKey(resource.title));
    if (at >= 0) refresh(at, resource);
    else taken.add(merged.push(resource) - 1);
  }
  return merged;
}

function updateChapter(stored, incoming, ctx) {
  // A topic the admin chose to keep as a topic in this import is not moved.
  const incomingTopics = new Set((incoming.topics || []).map((t) => buildMatchKey(t.name)));
  const existing = liftQuestionTopics(stored, { keep: (t) => incomingTopics.has(buildMatchKey(t.name)) });
  // The chapter PDF is recognised by the chapter's own key even when its title reads
  // like a question paper; every other question PDF is left to mergeQuestions.
  const ownKey = existing.source?.importKey;
  const isChapterPdf = (r) => categoryOf(r) !== 'question' || (!!ownKey && r.source.importKey === ownKey);

  // The existing title wins: it may be an admin's tidied version of the detected one,
  // and the match key is identical either way.
  const title = existing.title;
  return {
    ...existing,
    description: existing.description ? existing.description : incoming.description || '',
    topics: mergeTopics(existing.topics, incoming.topics, ctx),
    resources: mergeQuestions(
      mergeResources(existing.resources, buildImportResource(title, incoming, incoming.file ?? ctx.file), {
        isCandidate: isChapterPdf,
      }),
      incoming.questions
    ),
    source: importSource({
      importKey: incoming.importKey,
      file: incoming.file ?? ctx.file,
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
    resources: mergeQuestions(
      [buildImportResource(incoming.title, incoming, incoming.file ?? ctx.file)].filter(Boolean),
      incoming.questions
    ),
    source: importSource({
      importKey: incoming.importKey,
      file: incoming.file ?? ctx.file,
      detectedBy: ctx.detectedBy,
      previous: null,
      now: ctx.now,
    }),
  };
}

/*
 * Sorts every existing chapter and every detected chapter into exactly one of
 * six buckets, without changing anything. This is what the review screen shows
 * the admin before they commit to an import.
 *
 * `updates[].keptResourceCount` is how many of the existing chapter's resources
 * the merge will carry over untouched — the number the UI uses to promise "your
 * N attachments stay".
 *
 * `skippedHandMade[]` is `{ existing, incoming }`: a detected chapter that the
 * import will do nothing with because the admin already has a chapter of the
 * same name that it must not touch (guarantee 8). Both sides are reported so the
 * panel can name them — "'Metals & Non-metals' is already in your syllabus as
 * your own chapter 'Metals and Non-metals'; the PDF's pages were not attached."
 * Without this the admin sees a chapter silently miss out and concludes the
 * import is broken.
 *
 * `placeholders[]` holds untouched starter chapters, which `applyImport` drops when it
 * adds or updates at least one real chapter.
 */
export function classifyImport(existingChapters, analysis) {
  const untouched = [];
  const placeholders = [];
  // Queues per match key: a book may repeat a title, and the second detected copy
  // must pair with the second existing copy instead of fusing into the first.
  const available = new Map();
  // Key -> the hand-made chapter owning it, so a collision can be reported with the
  // admin's own chapter, not just its key.
  const claimedByHand = new Map();
  // Queues per stored `source.importKey`. Re-importing the same file yields the very
  // same key, so this pairs a chapter the admin renamed in the builder — whose title
  // no longer matches the PDF's — instead of reporting it gone and appending a
  // duplicate beside it. Queued, not a plain Map, for the same reason as `available`.
  const availableByImportKey = new Map();

  for (const chapter of existingChapters || []) {
    if (isStarterChapter(chapter)) {
      placeholders.push(chapter);
      continue;
    }
    const key = buildMatchKey(chapter.title);
    // Strict: only `'pdf-import'` is ours. A hand-made chapter, a legacy row with no
    // `source` at all, or one carrying some future kind we do not recognise all land in
    // `untouched` — an unknown kind takes the safe side, exactly as resources do.
    if (!isImported(chapter)) {
      untouched.push(chapter);
      if (!claimedByHand.has(key)) claimedByHand.set(key, chapter);
      continue;
    }
    if (!available.has(key)) available.set(key, []);
    available.get(key).push(chapter);
    const importKey = chapter.source?.importKey;
    if (importKey) {
      if (!availableByImportKey.has(importKey)) availableByImportKey.set(importKey, []);
      availableByImportKey.get(importKey).push(chapter);
    }
  }

  const updates = [];
  const newChapters = [];
  const skippedHandMade = [];
  // A chapter is in both maps, so whichever queue reaches it second must skip it.
  const paired = new Set();
  const take = (queue) => {
    while (queue?.length) {
      const chapter = queue.shift();
      if (!paired.has(chapter)) {
        paired.add(chapter);
        return chapter;
      }
    }
    return null;
  };
  const addUpdate = (existing, incoming) => updates.push({
    existing,
    incoming,
    keptResourceCount: (existing.resources || []).filter((r) => !isImported(r)).length,
  });

  // Page order once, here, so pairing duplicate titles against the queues and appending
  // new chapters cannot disagree about which detected copy comes first.
  const detected = [...(analysis?.chapters || [])].sort((a, b) => a.pageStart - b.pageStart);

  // Pass 1 — pair on the stored importKey: the same file's exact identity, which
  // survives the admin renaming the chapter (9). A whole pass of its own, before any
  // title matching, so a detected chapter cannot take a row by title that a later
  // detected chapter owns outright by key.
  const unpaired = [];
  for (const incoming of detected) {
    const existing = incoming.importKey && take(availableByImportKey.get(incoming.importKey));
    if (existing) addUpdate(existing, incoming);
    else unpaired.push(incoming);
  }

  // Pass 2 — the normalised title, which is all a different file (a new edition, with
  // all-new hashes) leaves to match on.
  for (const incoming of unpaired) {
    const key = buildMatchKey(incoming.title);
    const existing = take(available.get(key));
    if (existing) {
      addUpdate(existing, incoming);
      continue;
    }
    // A hand-made chapter already owns this title. It is not ours to update, and
    // appending a second chapter with the same title would duplicate it in the
    // student's view, so the detected chapter is dropped — and reported, because a
    // drop the admin cannot see reads as a broken import (guarantee 8).
    if (claimedByHand.has(key)) {
      skippedHandMade.push({ existing: claimedByHand.get(key), incoming });
      continue;
    }
    newChapters.push(incoming);
  }
  // Two passes interleave the buckets; the review panel reads them in page order.
  updates.sort((a, b) => a.incoming.pageStart - b.incoming.pageStart);

  const matched = new Set(updates.map((u) => u.existing));
  const missing = (existingChapters || []).filter((c) => isImported(c) && !matched.has(c));

  return { newChapters, updates, missing, untouched, skippedHandMade, placeholders };
}

/*
 * Produces the merged `chapters[]` the admin's form is populated with. Reads
 * only; the input arrays and every hand-made row inside them come out
 * unmodified. `file` is `{ url, fileHash, filename }` (the caller passes
 * `analysis.file`), and `removeMissingKeys` holds the `source.importKey` (or, for older callers, the `buildMatchKey`) of each
 * no-longer-detected chapter the admin explicitly ticked for removal.
 *
 * `now` is injectable only so the idempotency guarantee can be *proved*: a test
 * passes two different clocks and still expects identical output. Production
 * callers leave it alone.
 */
export function applyImport(existingChapters, analysis, { file, removeMissingKeys = [], now = new Date() } = {}) {
  const ctx = { file, detectedBy: analysis?.detectedBy || '', now };
  const { updates, missing, newChapters, placeholders } = classifyImport(existingChapters, analysis);
  // Never leaves a subject with nothing: the starter goes only when something replaces it.
  const dropped = new Set(updates.length + newChapters.length > 0 ? placeholders : []);

  const incomingFor = new Map(updates.map((u) => [u.existing, u.incoming]));
  const missingSet = new Set(missing);
  const toRemove = new Set(removeMissingKeys);

  const merged = [];
  for (const chapter of existingChapters || []) {
    if (dropped.has(chapter)) continue;
    const incoming = incomingFor.get(chapter);
    if (incoming) {
      merged.push(updateChapter(chapter, incoming, ctx));
      continue;
    }
    // Missing chapters are kept unless ticked; hand-made chapters are never in
    // `missing`, so no key can remove one.
    // The row's stored `source.importKey` is the identity the admin UI sends; the title
    // match key is still accepted so older callers keep working.
    if (
      missingSet.has(chapter) &&
      (toRemove.has(chapter.source?.importKey) || toRemove.has(buildMatchKey(chapter.title)))
    ) continue;
    merged.push(chapter);
  }

  // `classifyImport` already returned these in page order.
  for (const incoming of newChapters) merged.push(createChapter(incoming, ctx));
  return merged;
}
