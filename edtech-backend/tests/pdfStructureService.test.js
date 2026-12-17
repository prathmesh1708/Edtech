import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { detectStructure, PdfReadError } from '../services/pdfStructureService.js';
import { withOutline, plain, empty } from './fixtures/makePdfFixtures.js';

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
