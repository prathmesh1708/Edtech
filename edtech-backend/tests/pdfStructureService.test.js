import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { detectStructure, PdfReadError } from '../services/pdfStructureService.js';
import { withOutline, withTocNoOutline, plain, empty } from './fixtures/makePdfFixtures.js';

afterEach(() => {
  delete process.env.PDF_IMPORT_MAX_PAGES;
  delete process.env.PDF_IMPORT_TIMEOUT_MS;
});

test('reads chapters from the PDF outline', async () => {
  const result = await detectStructure(await withOutline(), { fileHash: 'h1' });
  assert.equal(result.detectedBy, 'outline');
  assert.equal(result.confidence, 'high');
  assert.equal(result.pageCount, 40);
  assert.equal(result.chapters.length, 3);
  assert.equal(result.chapters[0].pageStart, 1);
  assert.equal(result.chapters[0].pageEnd, 14);
  assert.equal(result.chapters[1].pageStart, 15);
  assert.equal(result.chapters[1].pageEnd, 29);
  assert.equal(result.chapters[2].pageEnd, 40);
  assert.equal(result.chapters[0].topics.length, 2);
  assert.deepEqual(result.chapters[0].topics[0], { name: 'Euclid division lemma', pageStart: 3 });
  for (const chapter of result.chapters) assert.ok(chapter.importKey);
  assert.equal(new Set(result.chapters.map((c) => c.importKey)).size, 3);
});

test('falls back to the table of contents, correcting for front matter', async () => {
  const result = await detectStructure(await withTocNoOutline(), { fileHash: 'h1' });
  assert.equal(result.detectedBy, 'toc');
  assert.equal(result.confidence, 'medium');
  assert.equal(result.chapters.length, 5);
  // Printed page 1 is PDF page 4: the offset of 3 was calibrated, not assumed.
  assert.equal(result.chapters[0].pageStart, 4);
  assert.equal(result.chapters[0].pageEnd, 6);
  assert.equal(result.chapters[4].pageStart, 16);
  assert.equal(result.chapters[4].pageEnd, 20);
  assert.ok(result.chapters[0].importKey);
});

test('reports no structure for a PDF with no outline', async () => {
  const result = await detectStructure(await plain(), { fileHash: 'h1' });
  assert.equal(result.chapters.length, 0);
  assert.equal(result.detectedBy, 'none');
  assert.equal(result.pageCount, 40);
});

test('a one-page blank PDF reports no structure', async () => {
  const result = await detectStructure(await empty(), { fileHash: 'h1' });
  assert.equal(result.chapters.length, 0);
  assert.equal(result.pageCount, 1);
});

// pdf-lib cannot write encrypted PDFs, so this exercises our error mapping with
// a loader that fails the way pdfjs does for a password-protected file.
test('a password-protected PDF rejects with reason password', async () => {
  const loadDocument = () => ({
    promise: Promise.reject(Object.assign(new Error('No password given'), { name: 'PasswordException' })),
  });
  await assert.rejects(
    detectStructure(await plain(), { fileHash: 'h1', loadDocument }),
    (e) => e instanceof PdfReadError && e.reason === 'password',
  );
});

// Real bytes through the real pdfjs loader: keeps the mapping honest.
test('non-PDF bytes reject with reason corrupt', async () => {
  await assert.rejects(
    detectStructure(Buffer.from('this is not a pdf'), { fileHash: 'h1' }),
    (e) => e instanceof PdfReadError && e.reason === 'corrupt',
  );
});

test('a PDF over PDF_IMPORT_MAX_PAGES rejects with reason too-large', async () => {
  process.env.PDF_IMPORT_MAX_PAGES = '2';
  await assert.rejects(
    detectStructure(await plain(), { fileHash: 'h1' }),
    (e) => e instanceof PdfReadError && e.reason === 'too-large',
  );
});

test('a parse that outlasts PDF_IMPORT_TIMEOUT_MS rejects with reason timeout, not too-large', async () => {
  process.env.PDF_IMPORT_TIMEOUT_MS = '20';
  const loadDocument = () => ({ promise: new Promise(() => {}) });
  await assert.rejects(
    detectStructure(await plain(), { fileHash: 'h1', loadDocument }),
    (e) => e instanceof PdfReadError && e.reason === 'timeout',
  );
});

// Stub shaped like the pdfjs document: lets us drive destination shapes that
// pdf-lib fixtures cannot easily produce. Returns a loader plus a destroy spy.
function stubLoader({ numPages = 40, outline, destinations = {}, pageIndex = (ref) => ref.page, getPage }) {
  const state = { destroyed: 0 };
  const pdf = {
    numPages,
    getOutline: async () => outline,
    getPage: getPage ?? (async () => ({
      getViewport: () => ({ height: 400 }),
      getTextContent: async () => ({ items: [] }),
    })),
    getDestination: async (name) => {
      const d = destinations[name];
      if (d instanceof Error) throw d;
      return d;
    },
    getPageIndex: async (ref) => {
      const i = pageIndex(ref);
      if (i instanceof Error) throw i;
      return i;
    },
  };
  const loadDocument = () => ({
    promise: Promise.resolve(pdf),
    destroy: async () => {
      state.destroyed += 1;
    },
  });
  return { loadDocument, state };
}

test('named destinations resolve to pages', async () => {
  const { loadDocument } = stubLoader({
    outline: [
      { title: 'Alpha', dest: 'ch1', items: [{ title: 'Alpha topic', dest: 'ch1t', items: [] }] },
      { title: 'Beta', dest: 'ch2', items: [] },
    ],
    destinations: {
      ch1: [{ page: 0 }, { name: 'XYZ' }],
      ch1t: [{ page: 4 }, { name: 'XYZ' }],
      ch2: [{ page: 19 }, { name: 'XYZ' }],
    },
  });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument });
  assert.equal(result.detectedBy, 'outline');
  assert.deepEqual(
    result.chapters.map((c) => [c.title, c.pageStart, c.pageEnd]),
    [['Alpha', 1, 19], ['Beta', 20, 40]],
  );
  assert.deepEqual(result.chapters[0].topics, [{ name: 'Alpha topic', pageStart: 5 }]);
});

test('unresolvable destinations are dropped and siblings survive', async () => {
  const { loadDocument } = stubLoader({
    outline: [
      { title: 'Good one', dest: 'ok', items: [] },
      { title: 'Throws', dest: 'boom', items: [] },
      { title: 'Missing', dest: 'nope', items: [] },
      { title: 'Garbage', dest: [null, { name: 'Fit' }], items: [] },
      { title: 'Page lookup fails', dest: [{ page: -1 }], items: [] },
      { title: 'No dest (URL action)', dest: null, items: [] },
      { title: 'Good two', dest: [{ page: 9 }], items: [] },
    ],
    destinations: { ok: [{ page: 0 }], boom: new Error('bad dest'), nope: null },
    pageIndex: (ref) => (ref.page < 0 ? new Error('no such page') : ref.page),
  });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument });
  assert.deepEqual(
    result.chapters.map((c) => [c.title, c.pageStart, c.pageEnd]),
    [['Good one', 1, 9], ['Good two', 10, 40]],
  );
});

test('two chapters with the same title get distinct importKeys', async () => {
  const { loadDocument } = stubLoader({
    outline: [
      { title: 'Exercises', dest: [{ page: 0 }], items: [] },
      { title: 'Chapter 2', dest: [{ page: 9 }], items: [] },
      { title: ' exercises ', dest: [{ page: 19 }], items: [] },
    ],
  });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument });
  assert.equal(result.chapters.length, 3);
  assert.equal(new Set(result.chapters.map((c) => c.importKey)).size, 3);
});

test('the loading task is destroyed after success, timeout and failure', async () => {
  const ok = stubLoader({ outline: [] });
  await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument: ok.loadDocument });
  assert.equal(ok.state.destroyed, 1);

  process.env.PDF_IMPORT_TIMEOUT_MS = '20';
  let destroyed = 0;
  const hang = () => ({ promise: new Promise(() => {}), destroy: async () => { destroyed += 1; } });
  await assert.rejects(
    detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument: hang }),
    (e) => e.reason === 'timeout',
  );
  assert.equal(destroyed, 1);

  const big = stubLoader({ numPages: 5000, outline: [] });
  await assert.rejects(
    detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument: big.loadDocument }),
    (e) => e.reason === 'too-large',
  );
  assert.equal(big.state.destroyed, 1);
});

test('a loader that throws synchronously rejects with PdfReadError', async () => {
  const loadDocument = () => {
    throw new Error('boom');
  };
  await assert.rejects(
    detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument }),
    (e) => e instanceof PdfReadError && e.reason === 'corrupt',
  );
});

test('unreadable page text falls back to the outline result with a warning', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { loadDocument } = stubLoader({
    outline: [{ title: 'Only', dest: [{ page: 0 }], items: [] }],
    getPage: async () => {
      throw new Error('corrupt page stream');
    },
  });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument });
  assert.equal(result.detectedBy, 'outline');
  assert.equal(result.chapters.length, 1);
  assert.ok(result.warnings.includes('The PDF text could not be read'));
});

test('a table of contents that cannot be anchored is reported with low confidence', async () => {
  const toc = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map(
    (name, i) => `${name} .......... ${1 + i * 5}`,
  );
  const { loadDocument } = stubLoader({
    numPages: 40,
    outline: null,
    getPage: async (n) => ({
      getViewport: () => ({ height: 400 }),
      getTextContent: async () => ({
        items:
          n === 2
            ? toc.map((str, i) => ({ str, height: 10, transform: [10, 0, 0, 10, 20, 300 - i * 20] }))
            : [],
      }),
    }),
  });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument });
  assert.equal(result.detectedBy, 'toc');
  assert.equal(result.confidence, 'low');
  assert.equal(result.chapters.length, 5);
  assert.ok(result.warnings.some((w) => /may be off/.test(w)));
});
