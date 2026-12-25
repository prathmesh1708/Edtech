// Run with: node --test tests/bodyLimits.test.js
//
// `express.json()` caps a body at 100 KB. A whole-textbook import blows straight
// through that: `preview-merge` posts the analysis *and* the form's chapters, and
// the Save that follows posts the merged array where every chapter and every topic
// carries a `source` block (40-hex importKey, 64-hex fileHash, timestamp) and each
// chapter a resource with the shared URL. A 60-chapter textbook lands in the
// 100–150 KB range, so the admin would get an opaque PayloadTooLargeError *after* a
// successful upload and parse.
//
// These tests run the real parser configuration (`mountBodyParsers`), not a copy of
// it, so a change to server.js's limits is what they fail on.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

import { mountBodyParsers } from '../config/bodyParsers.js';

let server;
let url;

// A chapter of roughly the size the import actually produces.
const importedChapter = (i) => ({
  title: `Chapter ${i}: Chemical Reactions, Equations and Their Everyday Applications`,
  description: 'Detected from the uploaded textbook, pages reviewed by the admin.',
  progress: 0,
  resources: [{
    title: `Chapter ${i} (pages ${i * 20}–${i * 20 + 19})`,
    type: 'pdf',
    url: 'http://localhost:5000/uploads/1766012345678-abcdef0123456789.pdf',
    provider: '',
    duration: '20 pages',
    pageStart: i * 20,
    pageEnd: i * 20 + 19,
    source: { kind: 'pdf-import', importKey: 'a'.repeat(40) }
  }],
  topics: Array.from({ length: 5 }, (_, t) => ({
    name: `Topic ${i}.${t + 1}: Writing and balancing a chemical equation`,
    completed: false,
    resources: [],
    source: {
      kind: 'pdf-import',
      importKey: 'b'.repeat(40),
      fileHash: 'c'.repeat(64),
      detectedBy: 'outline',
      importedAt: '2026-12-17T10:00:00.000Z'
    }
  })),
  source: {
    kind: 'pdf-import',
    importKey: 'd'.repeat(40),
    fileHash: 'c'.repeat(64),
    detectedBy: 'outline',
    importedAt: '2026-12-17T10:00:00.000Z'
  }
});

const textbookPayload = (count = 60) => ({
  chapters: Array.from({ length: count }, (_, i) => importedChapter(i + 1))
});

before(async () => {
  const app = express();
  mountBodyParsers(app);
  // Echo handlers: the unit under test is the parser configuration, so the routes
  // only have to report what arrived.
  const echo = (req, res) => res.json({ chapters: (req.body?.chapters || []).length });
  app.put('/api/syllabus/:id', echo);
  app.post('/api/syllabus-import/preview-merge', echo);
  app.post('/api/ai/chat', echo);
  app.post('/api/notifications', echo);
  // Express 5 reports a body that is over the limit through the error handler.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => res.status(err.status || 500).json({ type: err.type }));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const post = async (path, body, method = 'POST') => {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

describe('JSON body limits', () => {
  it('a 60-chapter textbook payload is over the 100 KB default', () => {
    const bytes = Buffer.byteLength(JSON.stringify(textbookPayload()));
    assert.ok(bytes > 100 * 1024, `payload is only ${bytes} bytes; the fixture no longer proves anything`);
  });

  it('accepts a whole-textbook merge preview', async () => {
    const res = await post('/api/syllabus-import/preview-merge', textbookPayload());
    assert.equal(res.status, 200);
    assert.equal(res.body.chapters, 60);
  });

  it('accepts the Save that follows an import', async () => {
    const res = await post('/api/syllabus/sys-1', textbookPayload(), 'PUT');
    assert.equal(res.status, 200);
    assert.equal(res.body.chapters, 60);
  });

  it('still raises the limit for AI chat', async () => {
    const res = await post('/api/ai/chat', textbookPayload());
    assert.equal(res.status, 200);
  });

  // The raise is per-route on purpose: everything else keeps the small default, so
  // one oversized body cannot be posted at any endpoint that never needs it.
  it('leaves the 100 KB default in place everywhere else', async () => {
    const res = await post('/api/notifications', textbookPayload());
    assert.equal(res.status, 413);
    assert.equal(res.body.type, 'entity.too.large');
  });
});
