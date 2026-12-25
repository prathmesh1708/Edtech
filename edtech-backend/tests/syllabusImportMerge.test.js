import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyImport, applyImport } from '../utils/syllabusImportMerge.js';
import { buildImportKey, buildMatchKey } from '../utils/chapterStructure.js';

const FILE_HASH = '9f2c0000';
const file = {
  url: 'http://localhost:5000/uploads/1766-ab12.pdf',
  fileHash: FILE_HASH,
  filename: 'class10-science.pdf',
};

// A chapter an admin typed by hand: source.kind '' everywhere, one video resource.
const handMade = () => ({
  _id: 'ch-hand',
  title: 'Revision Strategy',
  description: 'Watch this first.',
  progress: 40,
  topics: [{ _id: 't-h1', name: 'How to revise', completed: true, resources: [], source: { kind: '' } }],
  resources: [
    {
      _id: 'r-h1',
      title: 'Kickoff lecture',
      type: 'video',
      url: 'https://youtu.be/abc',
      provider: 'youtube',
      duration: '12:30',
      pageStart: null,
      pageEnd: null,
      source: { kind: '', importKey: '' },
    },
  ],
  source: { kind: '', importKey: '', fileHash: '', detectedBy: '', importedAt: null },
});

// An imported chapter carrying BOTH an import-owned pdf resource and a hand-added
// video, plus a topic the admin added that no PDF will ever detect.
const imported1 = () => ({
  _id: 'ch-1',
  title: 'Metals and Non-metals',
  description: '',
  progress: 55,
  topics: [
    {
      _id: 't-1',
      name: 'Properties of Metals',
      completed: true,
      // An admin attached this to the topic itself; a rebuild of the topic row would lose it.
      resources: [
        {
          _id: 'r-t1',
          title: 'Worksheet',
          type: 'pdf',
          url: 'https://example.com/worksheet.pdf',
          provider: '',
          duration: '2 pages',
          pageStart: null,
          pageEnd: null,
          source: { kind: '', importKey: '' },
        },
      ],
      source: { kind: 'pdf-import', importKey: 'old-topic-key', fileHash: 'oldhash', detectedBy: 'outline', importedAt: null },
    },
    {
      _id: 't-hand',
      name: 'Teacher notes on alloys',
      completed: false,
      resources: [],
      source: { kind: '', importKey: '', fileHash: '', detectedBy: '', importedAt: null },
    },
  ],
  resources: [
    {
      _id: 'r-1',
      title: 'Metals and Non-metals (pages 38–60)',
      type: 'pdf',
      url: 'http://localhost:5000/uploads/old-edition.pdf',
      provider: '',
      duration: '23 pages',
      pageStart: 38,
      pageEnd: 60,
      source: { kind: 'pdf-import', importKey: 'old-import-key' },
    },
    {
      _id: 'r-hand',
      title: 'Alloys lecture',
      type: 'video',
      url: 'https://youtu.be/metals',
      provider: 'youtube',
      duration: '21:04',
      pageStart: null,
      pageEnd: null,
      source: { kind: '', importKey: '' },
    },
  ],
  source: { kind: 'pdf-import', importKey: 'old-import-key', fileHash: 'oldhash', detectedBy: 'outline', importedAt: new Date('2025-01-01T00:00:00.000Z') },
});

// An imported chapter the new file no longer contains.
const imported2 = () => ({
  _id: 'ch-2',
  title: 'Periodic Classification',
  description: 'Mendeleev onwards.',
  progress: 10,
  topics: [],
  resources: [],
  source: { kind: 'pdf-import', importKey: 'old-key-2', fileHash: 'oldhash', detectedBy: 'outline', importedAt: new Date('2025-01-01T00:00:00.000Z') },
});

const existing = () => [handMade(), imported1(), imported2()];

const analysis = () => ({
  pageCount: 312,
  detectedBy: 'outline',
  confidence: 'high',
  warnings: [],
  chapters: [
    {
      // Differing prefix AND an ampersand: only buildMatchKey can line this up with I1.
      title: 'Chapter 4: Metals & Non-metals',
      pageStart: 41,
      pageEnd: 62,
      importKey: buildImportKey(FILE_HASH, 'Chapter 4: Metals & Non-metals'),
      topics: [
        { name: 'Properties of Metals', pageStart: 41 },
        { name: 'Corrosion', pageStart: 55 },
      ],
    },
    {
      title: 'Carbon Compounds',
      pageStart: 63,
      pageEnd: 90,
      importKey: buildImportKey(FILE_HASH, 'Carbon Compounds'),
      topics: [],
    },
  ],
});

const opts = (overrides = {}) => ({ file, removeMissingKeys: [], ...overrides });
const byTitle = (chapters, title) => chapters.find((c) => c.title === title);
const importedPdf = (chapter) => chapter.resources.find((r) => r.source?.kind === 'pdf-import');

// --- classifyImport -------------------------------------------------------

test('classifyImport: untouched contains the hand-made chapter and only it', () => {
  const { untouched } = classifyImport(existing(), analysis());
  assert.equal(untouched.length, 1);
  assert.equal(untouched[0]._id, 'ch-hand');
});

test('classifyImport: updates match across a differing prefix and ampersand', () => {
  const { updates } = classifyImport(existing(), analysis());
  assert.equal(updates.length, 1);
  assert.equal(updates[0].existing._id, 'ch-1');
  assert.equal(updates[0].incoming.title, 'Chapter 4: Metals & Non-metals');
  // The hand-added video is the one resource carried over untouched.
  assert.equal(updates[0].keptResourceCount, 1);
});

test('classifyImport: missing contains the imported chapter absent from the new file', () => {
  const { missing } = classifyImport(existing(), analysis());
  assert.equal(missing.length, 1);
  assert.equal(missing[0]._id, 'ch-2');
});

test('classifyImport: newChapters contains the chapter with no existing match', () => {
  const { newChapters } = classifyImport(existing(), analysis());
  assert.equal(newChapters.length, 1);
  assert.equal(newChapters[0].title, 'Carbon Compounds');
});

test('classifyImport reports a detected chapter that collides with a hand-made one', () => {
  // The admin typed 'Metals and Non-metals' by hand last month; the PDF detects it too.
  const handMetals = () => ({ ...handMade(), _id: 'ch-hand-metals', title: 'Metals and Non-metals' });
  const start = existing();
  start[1] = handMetals();

  const { skippedHandMade, newChapters, updates } = classifyImport(start, analysis());
  assert.equal(skippedHandMade.length, 1);
  assert.equal(skippedHandMade[0].existing._id, 'ch-hand-metals');
  assert.equal(skippedHandMade[0].incoming.title, 'Chapter 4: Metals & Non-metals');
  // It is reported instead of being silently treated as new or as an update.
  assert.ok(!newChapters.some((c) => buildMatchKey(c.title) === buildMatchKey('Metals and Non-metals')));
  assert.ok(!updates.some((u) => u.existing._id === 'ch-hand-metals'));

  // ...and the admin's chapter comes through applyImport byte-identical.
  const merged = applyImport(start, analysis(), opts());
  assert.deepEqual(byTitle(merged, 'Metals and Non-metals'), handMetals());
});

// --- applyImport: the guarantees -----------------------------------------

test('applyImport never touches a hand-made chapter', () => {
  const before = handMade();
  const merged = applyImport(existing(), analysis(), opts());
  assert.deepEqual(byTitle(merged, 'Revision Strategy'), before);
});

test('applyImport preserves chapter _id', () => {
  const merged = applyImport(existing(), analysis(), opts());
  assert.equal(byTitle(merged, 'Metals and Non-metals')._id, 'ch-1');
});

test('applyImport keeps a hand-added video on an imported chapter', () => {
  const merged = applyImport(existing(), analysis(), opts());
  const video = byTitle(merged, 'Metals and Non-metals').resources.find((r) => r.type === 'video');
  assert.deepEqual(video, imported1().resources[1]);
  // ...and in its original position in the array.
  assert.equal(byTitle(merged, 'Metals and Non-metals').resources.indexOf(video), 1);
});

test('applyImport keeps an import-owned topic identity, completion and resources', () => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const merged = applyImport(existing(), analysis(), opts({ now }));
  const topic = byTitle(merged, 'Metals and Non-metals').topics[0];
  // Only `source` may change: the _id, the completed flag and the admin's own
  // topic resource all have to come through untouched.
  assert.deepEqual(topic, {
    ...imported1().topics[0],
    source: {
      kind: 'pdf-import',
      importKey: buildImportKey(FILE_HASH, 'Properties of Metals', 0),
      fileHash: FILE_HASH,
      detectedBy: 'outline',
      importedAt: now,
    },
  });
  assert.equal(topic._id, 't-1');
  assert.equal(topic.completed, true);
  assert.deepEqual(topic.resources, imported1().topics[0].resources);
});

test('applyImport keeps a hand-added topic on an imported chapter', () => {
  const merged = applyImport(existing(), analysis(), opts());
  const topic = byTitle(merged, 'Metals and Non-metals').topics.find((t) => t.name === 'Teacher notes on alloys');
  assert.deepEqual(topic, imported1().topics[1]);
});

test('applyImport refreshes only the pdf-import resource', () => {
  const merged = applyImport(existing(), analysis(), opts());
  const chapter = byTitle(merged, 'Metals and Non-metals');
  assert.equal(chapter.resources.length, 2);
  const pdf = importedPdf(chapter);
  assert.equal(pdf.pageStart, 41);
  assert.equal(pdf.pageEnd, 62);
  assert.equal(pdf.url, file.url);
  assert.equal(pdf.title, 'Metals and Non-metals (pages 41–62)');
  assert.equal(pdf.duration, '22 pages');
  assert.equal(pdf.type, 'pdf');
});

test('applyImport keeps a missing chapter by default', () => {
  const merged = applyImport(existing(), analysis(), opts());
  assert.deepEqual(byTitle(merged, 'Periodic Classification'), imported2());
});

test('applyImport removes a missing chapter only when its key is listed', () => {
  const key = buildMatchKey('Periodic Classification');
  const merged = applyImport(existing(), analysis(), opts({ removeMissingKeys: [key] }));
  assert.equal(byTitle(merged, 'Periodic Classification'), undefined);
  // The hand-made chapter is never removable, even if its key is listed.
  const stubborn = applyImport(existing(), analysis(), opts({ removeMissingKeys: [buildMatchKey('Revision Strategy')] }));
  assert.ok(byTitle(stubborn, 'Revision Strategy'));
});

test('applyImport removes exactly the missing chapter whose source.importKey is listed', () => {
  const merged = applyImport(existing(), analysis(), opts({ removeMissingKeys: ['old-key-2'] }));
  assert.equal(byTitle(merged, 'Periodic Classification'), undefined);
  assert.ok(byTitle(merged, 'Revision Strategy'));
  assert.ok(byTitle(merged, 'Metals and Non-metals'));
  // Compared with keeping everything, only that one chapter is gone.
  const kept = applyImport(existing(), analysis(), opts());
  assert.deepEqual(kept.map((c) => c.title).filter((x) => !merged.some((m) => m.title === x)), ['Periodic Classification']);
});

test('applyImport never removes a hand-made or still-detected chapter by importKey', () => {
  const start = existing();
  start[0].source = { ...(start[0].source || {}), importKey: 'hand-key' };
  const merged = applyImport(start, analysis(), opts({ removeMissingKeys: ['hand-key', 'old-key-1'] }));
  assert.ok(byTitle(merged, 'Revision Strategy'));
  assert.ok(byTitle(merged, 'Metals and Non-metals'));
});

test('applyImport appends new chapters in page order', () => {
  const twoNew = analysis();
  twoNew.chapters.push({
    title: 'Acids, Bases and Salts',
    pageStart: 20,
    pageEnd: 40,
    importKey: buildImportKey(FILE_HASH, 'Acids, Bases and Salts'),
    topics: [],
  });
  const merged = applyImport(existing(), twoNew, opts());
  assert.deepEqual(
    merged.map((c) => c.title),
    ['Revision Strategy', 'Metals and Non-metals', 'Periodic Classification', 'Acids, Bases and Salts', 'Carbon Compounds'],
  );
});

test('applyImport builds a new chapter to the imported shape', () => {
  const merged = applyImport(existing(), analysis(), opts());
  const fresh = byTitle(merged, 'Carbon Compounds');
  assert.equal(fresh._id, undefined, 'never construct an _id');
  assert.equal(fresh.description, '');
  assert.equal(fresh.progress, 0);
  assert.equal(fresh.source.kind, 'pdf-import');
  assert.equal(fresh.source.fileHash, FILE_HASH);
  assert.equal(fresh.source.detectedBy, 'outline');
  assert.equal(fresh.source.importKey, buildImportKey(FILE_HASH, 'Carbon Compounds'));
  assert.deepEqual(importedPdf(fresh), {
    title: 'Carbon Compounds (pages 63–90)',
    type: 'pdf',
    category: 'chapter',
    url: file.url,
    provider: '',
    duration: '28 pages',
    pageStart: 63,
    pageEnd: 90,
    source: { kind: 'pdf-import', importKey: buildImportKey(FILE_HASH, 'Carbon Compounds') },
  });
});

test('applyImport is idempotent', () => {
  // Two DIFFERENT clocks: if any field were stamped per-apply rather than per-file, the
  // second result would carry the second clock and this would fail. Back-to-back
  // `new Date()` calls land in the same millisecond and would hide exactly that defect.
  const once = applyImport(existing(), analysis(), opts({ now: new Date('2026-12-17T10:00:00.000Z') }));
  const twice = applyImport(once, analysis(), opts({ now: new Date('2027-06-01T09:30:00.000Z') }));
  assert.deepEqual(twice, once);
});

test('applyImport keeps importedAt when the file has not changed', () => {
  const first = applyImport(existing(), analysis(), opts({ now: new Date('2026-12-17T10:00:00.000Z') }));
  const stamped = byTitle(first, 'Metals and Non-metals').source.importedAt;
  const second = applyImport(first, analysis(), opts({ now: new Date('2027-06-01T09:30:00.000Z') }));
  assert.equal(byTitle(second, 'Metals and Non-metals').source.importedAt, stamped);
  assert.equal(byTitle(second, 'Metals and Non-metals').topics[0].source.importedAt, byTitle(first, 'Metals and Non-metals').topics[0].source.importedAt);
});

test('applyImport re-stamps importedAt when the file hash changes', () => {
  const start = existing();
  const now = new Date('2026-12-17T10:00:00.000Z');
  // I1 was imported from 'oldhash'; this analysis comes from a different file.
  const merged = applyImport(start, analysis(), opts({ now }));
  assert.equal(byTitle(merged, 'Metals and Non-metals').source.importedAt, now);
  assert.notEqual(now.getTime(), imported1().source.importedAt.getTime());
});

test('applyImport updates the url on every imported resource when the file hash changes', () => {
  const first = applyImport(existing(), analysis(), opts());
  const newEdition = {
    url: 'http://localhost:5000/uploads/1799-cd34.pdf',
    fileHash: 'bbbb1111',
    filename: 'class10-science-2027.pdf',
  };
  const reanalysis = analysis();
  for (const chapter of reanalysis.chapters) chapter.importKey = buildImportKey(newEdition.fileHash, chapter.title);
  const second = applyImport(first, reanalysis, { file: newEdition, removeMissingKeys: [] });

  const imports = second.flatMap((c) => c.resources).filter((r) => r.source?.kind === 'pdf-import');
  assert.equal(imports.length, 2);
  for (const resource of imports) assert.equal(resource.url, newEdition.url);
  // The hand-added video still points at YouTube.
  assert.equal(byTitle(second, 'Metals and Non-metals').resources[1].url, 'https://youtu.be/metals');
});

test('applyImport leaves a chapter with an unrecognised source kind alone', () => {
  // Nothing produces this kind today. If a later feature does, the import must treat it
  // like a hand-made row rather than assume "not hand-made" means "mine".
  const start = existing();
  start[2] = { ...imported2(), source: { ...imported2().source, kind: 'manual-upload' } };
  const { untouched, missing } = classifyImport(start, analysis());
  assert.ok(untouched.some((c) => c._id === 'ch-2'));
  assert.equal(missing.length, 0);
  // ...so even listing its key cannot remove it.
  const merged = applyImport(start, analysis(), opts({ removeMissingKeys: [buildMatchKey('Periodic Classification')] }));
  assert.deepEqual(byTitle(merged, 'Periodic Classification'), start[2]);
});

test('applyImport does not crash on a file with no hash', () => {
  // With no previous row and no hash, `undefined === undefined` makes the same-file test
  // true; the row still has to come out with importedAt null rather than throwing.
  const merged = applyImport([], analysis(), { file: { url: 'http://x/y.pdf' } });
  assert.equal(merged.length, 2);
  assert.equal(merged[0].source.importedAt, null);
});

test('classifyImport pairs duplicate titles in page order, not analysis order', () => {
  const twins = [
    { _id: 'ch-ex-1', title: 'Exercise', description: '', progress: 0, topics: [], resources: [], source: { kind: 'pdf-import', importKey: 'ex-1', fileHash: 'oldhash', detectedBy: 'outline', importedAt: null } },
    { _id: 'ch-ex-2', title: 'Exercise', description: '', progress: 0, topics: [], resources: [], source: { kind: 'pdf-import', importKey: 'ex-2', fileHash: 'oldhash', detectedBy: 'outline', importedAt: null } },
  ];
  // Detected out of order: the later-paged copy listed first.
  const unsorted = {
    detectedBy: 'outline',
    chapters: [
      { title: 'Exercise', pageStart: 200, pageEnd: 210, importKey: buildImportKey(FILE_HASH, 'Exercise', 1), topics: [] },
      { title: 'Exercise', pageStart: 100, pageEnd: 110, importKey: buildImportKey(FILE_HASH, 'Exercise', 0), topics: [] },
    ],
  };
  const { updates } = classifyImport(twins, unsorted);
  // The first existing copy must take the first page range, not the last one.
  assert.deepEqual(
    updates.map((u) => [u.existing._id, u.incoming.pageStart]),
    [['ch-ex-1', 100], ['ch-ex-2', 200]],
  );
});

test('applyImport does not overwrite a non-empty existing description', () => {
  const start = existing();
  start[1].description = 'Written by the teacher.';
  const withDescriptions = analysis();
  withDescriptions.chapters[0].description = 'Auto-generated blurb.';
  const merged = applyImport(start, withDescriptions, opts());
  assert.equal(byTitle(merged, 'Metals and Non-metals').description, 'Written by the teacher.');

  // ...but fills a blank one.
  const blank = applyImport(existing(), withDescriptions, opts());
  assert.equal(byTitle(blank, 'Metals and Non-metals').description, 'Auto-generated blurb.');
});

// --- re-import of the same file after the admin renamed a chapter ----------
//
// The "existing title wins" rule means a tidied title no longer matches the PDF's,
// so title matching alone would list the admin's chapter as gone AND append a
// duplicate. The stored `source.importKey` is identical for the same file, so it
// is the stronger identity and is consulted first.

const renamedFromSameFile = () => [{
  _id: 'ch-renamed',
  title: 'Metals & Non-metals (rewritten for Class 10)',
  description: 'Teacher rewrite.',
  progress: 70,
  topics: [],
  resources: [],
  source: {
    kind: 'pdf-import',
    importKey: buildImportKey(FILE_HASH, 'Chapter 4: Metals & Non-metals'),
    fileHash: FILE_HASH,
    detectedBy: 'outline',
    importedAt: new Date('2025-01-01T00:00:00.000Z'),
  },
}];

const onlyMetals = () => ({ ...analysis(), chapters: [analysis().chapters[0]] });

test('classifyImport pairs a renamed chapter on its importKey, not its title', () => {
  const { updates, missing, newChapters } = classifyImport(renamedFromSameFile(), onlyMetals());
  assert.equal(updates.length, 1);
  assert.equal(updates[0].existing._id, 'ch-renamed');
  assert.equal(missing.length, 0);
  assert.equal(newChapters.length, 0);
});

test('applyImport does not duplicate a renamed chapter on re-import of the same file', () => {
  const merged = applyImport(renamedFromSameFile(), onlyMetals(), opts());
  assert.equal(merged.length, 1, 'no duplicate appended');
  assert.equal(merged[0]._id, 'ch-renamed');
  // The admin's title and description survive; only the page pointer is refreshed.
  assert.equal(merged[0].title, 'Metals & Non-metals (rewritten for Class 10)');
  assert.equal(merged[0].description, 'Teacher rewrite.');
  assert.equal(importedPdf(merged[0]).pageStart, 41);
  assert.equal(importedPdf(merged[0]).pageEnd, 62);
});

test('classifyImport does not let a title match steal a row another detected chapter owns by key', () => {
  // Two chapters share a title in this book; the admin renamed neither, but only the
  // second one's row is still stored. Pairing by title in page order would hand that
  // row to the first detected copy and call the second one new.
  const stored = [{
    _id: 'ch-ex-2',
    title: 'Exercise',
    description: '',
    progress: 0,
    topics: [],
    resources: [],
    source: {
      kind: 'pdf-import',
      importKey: buildImportKey(FILE_HASH, 'Exercise', 1),
      fileHash: FILE_HASH,
      detectedBy: 'outline',
      importedAt: null,
    },
  }];
  const twoExercises = {
    detectedBy: 'outline',
    chapters: [
      { title: 'Exercise', pageStart: 100, pageEnd: 110, importKey: buildImportKey(FILE_HASH, 'Exercise', 0), topics: [] },
      { title: 'Exercise', pageStart: 200, pageEnd: 210, importKey: buildImportKey(FILE_HASH, 'Exercise', 1), topics: [] },
    ],
  };
  const { updates, newChapters, missing } = classifyImport(stored, twoExercises);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].existing._id, 'ch-ex-2');
  assert.equal(updates[0].incoming.pageStart, 200, 'paired with its own key, not the first title match');
  assert.equal(newChapters.length, 1);
  assert.equal(newChapters[0].pageStart, 100);
  assert.equal(missing.length, 0);
});

/* ── Folder import: one PDF per chapter ──────────────────────────────────────
 * Every chapter carries its own file instead of sharing one, and there is no
 * page range because the admin already did the splitting.
 */

const FOLDER = { detectedBy: 'folder', confidence: 'high', warnings: [] };
const ownFile = (n, pageCount = 22) => ({
  url: `http://localhost:5000/uploads/own-${n}.pdf`,
  fileHash: `hash-${n}`,
  filename: `${n}.pdf`,
  pageCount,
});
const folderChapter = (title, n, extra = {}) => ({
  title,
  importKey: buildImportKey(`hash-${n}`, title, 0),
  pageStart: null,
  pageEnd: null,
  file: ownFile(n),
  topics: [],
  ...extra,
});

test('applyImport: a chapter carrying its own file uses it, not the shared one', () => {
  const analysis = { ...FOLDER, chapters: [folderChapter('Metals', 'metals')] };
  const [chapter] = applyImport([], analysis, { file });
  assert.equal(chapter.resources[0].url, 'http://localhost:5000/uploads/own-metals.pdf');
  assert.equal(chapter.source.fileHash, 'hash-metals');
});

test('applyImport: a chapter without its own file still uses the shared one', () => {
  const analysis = {
    detectedBy: 'outline',
    chapters: [{ title: 'Ch', importKey: 'k', pageStart: 1, pageEnd: 9, topics: [] }],
  };
  const [chapter] = applyImport([], analysis, { file });
  assert.equal(chapter.resources[0].url, file.url);
  assert.equal(chapter.source.fileHash, FILE_HASH);
});

test("applyImport: a folder chapter's resource has no page range and no page suffix", () => {
  const analysis = { ...FOLDER, chapters: [folderChapter('Metals', 'metals')] };
  const [chapter] = applyImport([], analysis, {});
  const [resource] = chapter.resources;
  assert.equal(resource.title, 'Metals');
  assert.equal(resource.pageStart, null);
  assert.equal(resource.pageEnd, null);
  assert.equal(resource.duration, '22 pages');
  assert.equal(resource.type, 'pdf');
});

test('applyImport: changing one file re-stamps only that chapter', () => {
  const analysis = {
    ...FOLDER,
    chapters: [folderChapter('A', 'a'), folderChapter('B', 'b')],
  };
  const first = applyImport([], analysis, {}, );
  const changed = {
    ...FOLDER,
    chapters: [
      folderChapter('A', 'a'),
      { ...folderChapter('B', 'b'), file: { ...ownFile('b'), fileHash: 'hash-b2' } },
    ],
  };
  const second = applyImport(first, changed, { now: new Date('2027-01-01') });
  assert.deepEqual(second[0].source.importedAt, first[0].source.importedAt);
  assert.notDeepEqual(second[1].source.importedAt, first[1].source.importedAt);
  assert.equal(second[1].source.fileHash, 'hash-b2');
});

// REVIEW FOCUS 3: two files whose extracted titles match must stay two chapters.
test('applyImport: two chapters with identical titles stay two chapters and pair one-to-one', () => {
  const analysis = {
    ...FOLDER,
    chapters: [folderChapter('Exercises', 'ex1'), folderChapter('Exercises', 'ex2')],
  };
  const first = applyImport([], analysis, {});
  assert.equal(first.length, 2);
  assert.notEqual(first[0].source.importKey, first[1].source.importKey);
  const second = applyImport(first, analysis, {});
  assert.equal(second.length, 2, 'no duplicate appended on re-import');
});

test('applyImport: a topic carrying its own file gets one resource pointing at it', () => {
  const analysis = {
    ...FOLDER,
    chapters: [folderChapter('Metals', 'metals', {
      topics: [{ name: 'Properties', file: ownFile('props', 4) }],
    })],
  };
  const [chapter] = applyImport([], analysis, {});
  const [topic] = chapter.topics;
  assert.equal(topic.resources.length, 1);
  assert.equal(topic.resources[0].url, 'http://localhost:5000/uploads/own-props.pdf');
  assert.equal(topic.resources[0].pageStart, null);
  assert.equal(topic.resources[0].source.kind, 'pdf-import');
});

test('applyImport: a topic with no file still gets no resource', () => {
  const analysis = {
    detectedBy: 'outline',
    chapters: [{
      title: 'Ch', importKey: 'k', pageStart: 1, pageEnd: 9,
      topics: [{ name: 'Topic 1' }],
    }],
  };
  const [chapter] = applyImport([], analysis, { file });
  assert.deepEqual(chapter.topics[0].resources, []);
});

test('applyImport: a hand-added topic resource survives a folder re-import', () => {
  const analysis = {
    ...FOLDER,
    chapters: [folderChapter('Metals', 'metals', {
      topics: [{ name: 'Properties', file: ownFile('props', 4) }],
    })],
  };
  const first = applyImport([], analysis, {});
  const video = { title: 'Lecture', type: 'video', url: 'https://youtu.be/x', source: { kind: '', importKey: '' } };
  first[0].topics[0].resources.unshift(video);
  const second = applyImport(first, analysis, {});
  assert.deepEqual(second[0].topics[0].resources[0], video, 'hand-added video kept at its index');
  assert.equal(second[0].topics[0].resources[1].source.kind, 'pdf-import');
});

// Pre-flight ruling F1: a sub-folder with no PDF of its own is a container, not a crash.
test('applyImport: a chapter with no file anywhere gets no resource and does not throw', () => {
  const analysis = {
    ...FOLDER,
    chapters: [{
      title: '03-metals',
      importKey: 'k-container',
      pageStart: null,
      pageEnd: null,
      topics: [{ name: 'Properties', file: ownFile('props', 4) }],
    }],
  };
  const [chapter] = applyImport([], analysis, {});
  assert.deepEqual(chapter.resources, []);
  assert.equal(chapter.topics[0].resources.length, 1);
  assert.equal(chapter.source.fileHash, '');
});

test('applyImport: a container chapter is idempotent across re-imports', () => {
  // A sub-folder holding no PDF of its own stores fileHash '' while the incoming
  // file is undefined. Comparing those two un-normalised re-stamped importedAt on
  // every apply, which is the drift guarantee 7 forbids.
  const analysis = {
    ...FOLDER,
    chapters: [{
      title: '03-metals',
      importKey: 'k-container',
      pageStart: null,
      pageEnd: null,
      topics: [{ name: 'Properties', file: ownFile('props', 4) }],
    }],
  };
  const first = applyImport([], analysis, {}, );
  const second = applyImport(first, analysis, { now: new Date('2027-06-06') });
  assert.deepEqual(second, first, 'a repeat import of the same folder must not drift');
});

/* ── Question PDFs ─────────────────────────────────────────────────────────── */

const question = (title, n) => ({ title, file: ownFile(n, 6) });
const lightWithQuestions = (n = 'q') => ({
  ...FOLDER,
  chapters: [folderChapter('Light', 'light', { questions: [question('Important Questions and PYQs', n)] })],
});
const files = (chapter) => chapter.resources.map((r) => [r.category, r.title, r.url.split('/').pop()]);

test('applyImport: a chapter keeps its chapter PDF and question PDF apart', () => {
  const [chapter] = applyImport([], lightWithQuestions(), {});
  assert.deepEqual(files(chapter), [
    ['chapter', 'Light', 'own-light.pdf'],
    ['question', 'Important Questions and PYQs', 'own-q.pdf'],
  ]);
  assert.deepEqual(chapter.topics, []);
});

test('applyImport: importing the same folder twice changes nothing', () => {
  const first = applyImport([], lightWithQuestions(), {});
  assert.deepEqual(applyImport(first, lightWithQuestions(), { now: new Date('2027-06-06') }), first);
});

test('applyImport: a re-import without the question PDF does not delete it', () => {
  const first = applyImport([], lightWithQuestions(), {});
  const [chapter] = applyImport(first, { ...FOLDER, chapters: [folderChapter('Light', 'light')] }, {});
  assert.equal(chapter.resources.length, 2);
});

test('applyImport: a corrected question PDF replaces the old one and keeps its title and _id', () => {
  const first = applyImport([], lightWithQuestions(), {});
  Object.assign(first[0].resources[1], { _id: 'r-q' });
  const [chapter] = applyImport(first, lightWithQuestions('q2'), {});
  assert.deepEqual(files(chapter)[1], ['question', 'Important Questions and PYQs', 'own-q2.pdf']);
  assert.equal(chapter.resources[1]._id, 'r-q');
  assert.equal(chapter.resources.length, 2);
});

test('applyImport: two question PDFs with the same title both stay, on re-import too', () => {
  const two = {
    ...FOLDER,
    chapters: [folderChapter('Light', 'light', { questions: [question('PYQs', 'a'), question('PYQs', 'b')] })],
  };
  const first = applyImport([], two, {});
  assert.equal(first[0].resources.length, 3);
  assert.deepEqual(applyImport(first, two, {}), first);
});

test('applyImport: a question PDF the admin added by hand is never replaced', () => {
  const first = applyImport([], { ...FOLDER, chapters: [folderChapter('Light', 'light')] }, {});
  const mine = {
    title: 'Important Questions and PYQs', type: 'pdf', category: 'question', url: 'mine.pdf', source: { kind: '', importKey: '' },
  };
  first[0].resources.push(mine);
  const [chapter] = applyImport(first, lightWithQuestions(), {});
  assert.equal(chapter.resources[1], mine);
  assert.equal(chapter.resources.length, 3);
});

test('applyImport: a chapter PDF titled like a question paper is refreshed, not duplicated', () => {
  const pyqs = { ...FOLDER, chapters: [folderChapter('PYQs 2024', 'pyq')] };
  const first = applyImport([], pyqs, {});
  delete first[0].resources[0].category; // as stored before the field existed
  assert.equal(applyImport(first, pyqs, {})[0].resources.length, 1);
});

test('applyImport: a question topic from an older import becomes the question PDF', () => {
  const asTopic = {
    ...FOLDER,
    chapters: [folderChapter('Light', 'light', { topics: [{ name: 'Important Questions and PYQs', file: ownFile('old') }] })],
  };
  const old = applyImport([], asTopic, {});
  const [chapter] = applyImport(old, lightWithQuestions(), {});
  assert.deepEqual(chapter.topics, []);
  assert.deepEqual(files(chapter)[1], ['question', 'Important Questions and PYQs', 'own-q.pdf']);
  assert.equal(chapter.resources.length, 2);

  // The admin can still insist on a topic, and that has to be stable as well.
  assert.deepEqual(applyImport(old, asTopic, {}), old);
});

test('the untouched starter chapter gives way to imported chapters, and only then', () => {
  const starter = {
    _id: 's', title: 'Chapter 1: Overview & Intro', description: 'Basic fundamentals and core topics',
    progress: 0, resources: [], topics: [{ name: 'Topic 1.1', completed: false, resources: [] }],
  };
  assert.deepEqual(classifyImport([starter], lightWithQuestions()).placeholders, [starter]);
  assert.deepEqual(applyImport([starter], lightWithQuestions(), {}).map((c) => c.title), ['Light']);
  assert.deepEqual(applyImport([starter], { ...FOLDER, chapters: [] }, {}), [starter]);
  const edited = { ...starter, description: 'My notes' };
  assert.equal(applyImport([edited], lightWithQuestions(), {})[0], edited);
});
