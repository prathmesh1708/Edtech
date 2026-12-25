import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { detectStructure, readChapterTitle, topicsFromHeadings, PdfReadError } from '../services/pdfStructureService.js';
import { GeminiError } from '../services/geminiService.js';
import { withOutline, withTocNoOutline, withHeadingNoOutline, chapterWithSections, plain, empty } from './fixtures/makePdfFixtures.js';

afterEach(() => {
  delete process.env.PDF_IMPORT_MAX_PAGES;
  delete process.env.PDF_IMPORT_TIMEOUT_MS;
  delete process.env.PDF_IMPORT_AI_TIMEOUT_MS;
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

// A text-bearing book with no outline and no detectable headings: every page
// carries one plain body line, so tiers 1-2 find nothing and AI is consulted.
function bodyTextLoader(numPages = 40) {
  return stubLoader({
    numPages,
    outline: null,
    getPage: async (n) => ({
      getViewport: () => ({ height: 400 }),
      getTextContent: async () => ({
        items: [{ str: `some body text on page ${n}`, height: 10, transform: [10, 0, 0, 10, 20, 200] }],
      }),
    }),
  });
}

test('falls back to AI when outline and headings find nothing', async () => {
  const { loadDocument } = bodyTextLoader();
  let seen;
  const ai = async (request) => {
    seen = request;
    return {
      chapters: [
        { title: 'A', startPage: 1, topics: [{ name: 'T', startPage: 3 }] },
        { title: 'B', startPage: 21, topics: [] },
      ],
    };
  };
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'ai');
  assert.equal(result.confidence, 'low');
  assert.equal(result.chapters.length, 2);
  assert.equal(result.chapters[0].pageEnd, 20);
  assert.equal(result.chapters[1].pageEnd, 40);
  assert.deepEqual(result.chapters[0].topics, [{ name: 'T', pageStart: 3 }]);
  assert.ok(result.chapters[0].importKey);
  assert.match(seen.prompt, /\[page 1\]\nsome body text on page 1/);
  assert.ok(seen.responseSchema && seen.systemInstruction);
});

test('only the first 20 pages are sent in full, the rest are truncated', async () => {
  const long = 'x'.repeat(500);
  const { loadDocument } = stubLoader({
    numPages: 30,
    outline: null,
    getPage: async () => ({
      getViewport: () => ({ height: 400 }),
      getTextContent: async () => ({ items: [{ str: long, height: 10, transform: [10, 0, 0, 10, 20, 200] }] }),
    }),
  });
  let prompt;
  const ai = async (request) => {
    prompt = request.prompt;
    return { chapters: [] };
  };
  await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  const section = (n) => prompt.split('\n\n').find((s) => s.startsWith(`[page ${n}]`));
  assert.equal(section(20).length, '[page 20]\n'.length + 500);
  assert.equal(section(21).length, '[page 21]\n'.length + 200);
});

// REVIEW FOCUS 5
test('clamps and sorts AI page numbers', async () => {
  const { loadDocument } = bodyTextLoader(40);
  const ai = async () => ({
    chapters: [
      { title: 'Late', startPage: 60 },
      { title: 'Zero', startPage: 0 },
      { title: 'Far', startPage: 9999 },
      { title: 'First', startPage: 1 },
      { title: 'Fractional', startPage: 12.7, topics: [{ name: 'Off', startPage: 500 }] },
      { title: 'Text', startPage: 'abc' },
      { title: 'Missing' },
    ],
  });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'ai');
  const starts = result.chapters.map((c) => c.pageStart);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  assert.equal(new Set(starts).size, starts.length);
  for (const c of result.chapters) {
    assert.ok(c.pageStart >= 1 && c.pageStart <= 40);
    assert.ok(Number.isInteger(c.pageStart) && Number.isInteger(c.pageEnd));
    assert.ok(c.pageEnd >= c.pageStart);
    assert.ok(!Number.isNaN(c.pageStart + c.pageEnd));
  }
  assert.deepEqual(starts, [1, 12, 40]);
  assert.equal(result.chapters.at(-1).pageEnd, 40);
  // Topic start pages are clamped the same way as chapter starts.
  assert.deepEqual(result.chapters[1].topics, [{ name: 'Off', pageStart: 40 }]);
});

test('skips AI when it is not configured and reports none', async () => {
  const { loadDocument } = bodyTextLoader();
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai: null });
  assert.equal(result.detectedBy, 'none');
  assert.deepEqual(result.chapters, []);
  assert.ok(result.warnings.some((w) => /add chapters manually/i.test(w)));
});

test('a Gemini failure falls through to none with a warning instead of rejecting', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { loadDocument } = bodyTextLoader();
  const ai = async () => {
    throw new GeminiError('QUOTA', 429);
  };
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'none');
  assert.deepEqual(result.chapters, []);
  assert.ok(result.warnings.some((w) => /QUOTA/.test(w) && /manually/i.test(w)));
});

test('an AI answer with fewer than two usable chapters reports none', async () => {
  const { loadDocument } = bodyTextLoader();
  const ai = async () => ({ chapters: [{ title: 'Only', startPage: 3 }] });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'none');
  assert.ok(result.warnings.some((w) => /manually/i.test(w)));
});

test('a bug outside the Gemini call is not swallowed', async () => {
  const { loadDocument } = bodyTextLoader();
  const ai = async () => {
    throw new TypeError('our own bug');
  };
  await assert.rejects(detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai }), TypeError);
});

test('a PDF with no extractable text reports the scan warning and never calls AI', async () => {
  let called = false;
  const ai = async () => {
    called = true;
    return { chapters: [] };
  };
  const result = await detectStructure(await empty(), { fileHash: 'h', ai });
  assert.deepEqual(result.chapters, []);
  assert.equal(result.detectedBy, 'none');
  assert.match(result.warnings[0], /no extractable text/i);
  assert.equal(called, false);
});

test('a hanging AI call degrades to the none result with a warning, not a rejection', async (t) => {
  t.mock.method(console, 'error', () => {});
  process.env.PDF_IMPORT_AI_TIMEOUT_MS = '20';
  const { loadDocument, state } = bodyTextLoader();
  const ai = () => new Promise(() => {});
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'none');
  assert.deepEqual(result.chapters, []);
  assert.equal(result.pageCount, 40);
  assert.ok(result.warnings.some((w) => /TIMEOUT/.test(w) && /manually/i.test(w)));
  assert.equal(state.destroyed, 1);
});

test('the AI call is not bound by the PDF read timeout', async () => {
  process.env.PDF_IMPORT_TIMEOUT_MS = '30';
  const { loadDocument } = bodyTextLoader();
  const ai = async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    return { chapters: [{ title: 'A', startPage: 1 }, { title: 'B', startPage: 9 }] };
  };
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'ai');
});

// Deliberate: the gate is "fewer than two chapters", so one outline chapter
// does not protect itself from a successful AI result.
test('a single outline chapter is replaced when the AI finds two or more', async () => {
  const { loadDocument } = stubLoader({
    outline: [{ title: 'Title page', dest: [{ page: 0 }], items: [] }],
    getPage: async (n) => ({
      getViewport: () => ({ height: 400 }),
      getTextContent: async () => ({
        items: [{ str: `body ${n}`, height: 10, transform: [10, 0, 0, 10, 20, 200] }],
      }),
    }),
  });
  const ai = async () => ({ chapters: [{ title: 'A', startPage: 1 }, { title: 'B', startPage: 20 }] });
  const result = await detectStructure(Buffer.from('x'), { fileHash: 'h', loadDocument, ai });
  assert.equal(result.detectedBy, 'ai');
  assert.equal(result.confidence, 'low');
  assert.deepEqual(result.chapters.map((c) => c.title), ['A', 'B']);
});

test('readChapterTitle prefers the first top-level bookmark', async () => {
  const result = await readChapterTitle(await withOutline());
  assert.equal(result.title, 'Chapter 1: Real Numbers');
  assert.equal(result.titleSource, 'outline');
  assert.equal(result.pageCount, 40);
});

test('readChapterTitle falls back to the largest heading on page 1', async () => {
  const result = await readChapterTitle(await withHeadingNoOutline());
  assert.equal(result.title, 'Metals and Non-metals');
  assert.equal(result.titleSource, 'heading');
  assert.equal(result.pageCount, 3);
});

test('readChapterTitle returns an empty title for a PDF with no text and no outline', async () => {
  const result = await readChapterTitle(await empty());
  assert.deepEqual(result, { title: '', titleSource: '', pageCount: 1, topics: [], topicsSource: '' });
});

test('readChapterTitle rejects a password-protected file with PdfReadError', async () => {
  const loadDocument = () => ({
    promise: Promise.reject({ name: 'PasswordException' }),
    destroy: async () => {},
  });
  await assert.rejects(
    readChapterTitle(Buffer.from('x'), { loadDocument }),
    (err) => err instanceof PdfReadError && err.reason === 'password',
  );
});

test('readChapterTitle destroys the document on success and failure', async () => {
  const ok = stubLoader({ outline: [{ title: 'Alpha', dest: null, items: [] }] });
  const result = await readChapterTitle(Buffer.from('x'), { loadDocument: ok.loadDocument });
  assert.equal(result.title, 'Alpha');
  assert.equal(ok.state.destroyed, 1);

  const state = { destroyed: 0 };
  const loadDocument = () => ({
    promise: Promise.reject(new Error('not a pdf')),
    destroy: async () => { state.destroyed += 1; },
  });
  await assert.rejects(readChapterTitle(Buffer.from('x'), { loadDocument }), (e) => e.reason === 'corrupt');
  assert.equal(state.destroyed, 1);
});

test("readChapterTitle reads a chapter's topics from its bookmark children", async () => {
  const result = await readChapterTitle(await withOutline());
  assert.equal(result.topicsSource, 'outline');
  assert.deepEqual(result.topics, [
    { name: 'Euclid division lemma', pageStart: 3, pageEnd: 7 },
    { name: 'Fundamental theorem of arithmetic', pageStart: 8, pageEnd: 40 },
  ]);
});

test('readChapterTitle scans numbered sections when there is no outline', async () => {
  const result = await readChapterTitle(await chapterWithSections());
  assert.equal(result.title, 'Metals and Non-metals');
  assert.equal(result.topicsSource, 'headings');
  assert.deepEqual(result.topics, [
    { name: '3.1 Physical Properties', pageStart: 2, pageEnd: 3 },
    { name: '3.2 Chemical Properties', pageStart: 4, pageEnd: 5 },
    { name: '3.3 Corrosion', pageStart: 6, pageEnd: 6 },
  ]);
});

test('readChapterTitle returns no topics for a chapter with only its own title', async () => {
  const result = await readChapterTitle(await withHeadingNoOutline());
  assert.deepEqual(result.topics, []);
  assert.equal(result.topicsSource, '');
});

test('topicsFromHeadings drops a repeated running header and keeps the first page', () => {
  const topics = topicsFromHeadings(
    [
      { title: 'Chapter', page: 1, level: 1 },
      { title: '2.1 Alpha', page: 2, level: 2 },
      { title: '2.1 Alpha', page: 3, level: 2 },
      { title: '2.2 Beta', page: 4, level: 2 },
    ],
    6,
  );
  assert.deepEqual(topics, [
    { name: '2.1 Alpha', pageStart: 2, pageEnd: 3 },
    { name: '2.2 Beta', pageStart: 4, pageEnd: 6 },
  ]);
});

test('topicsFromHeadings ignores a topic whose page is outside the file', () => {
  const topics = topicsFromHeadings([{ title: '1.1 A', page: 99, level: 2 }], 5);
  assert.deepEqual(topics, []);
});
