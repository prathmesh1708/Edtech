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
      resources: [],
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
    url: file.url,
    provider: '',
    duration: '28 pages',
    pageStart: 63,
    pageEnd: 90,
    source: { kind: 'pdf-import', importKey: buildImportKey(FILE_HASH, 'Carbon Compounds') },
  });
});

test('applyImport is idempotent', () => {
  const once = applyImport(existing(), analysis(), opts());
  const twice = applyImport(once, analysis(), opts());
  assert.deepEqual(twice, once);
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
