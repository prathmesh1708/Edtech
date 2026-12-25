// Run with: node --test tests/syllabusImport.test.js
// HTTP layer over structure detection + merge. The defining property: analyze and
// preview-merge never change syllabus data, so the review panel is safe to cancel.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { createSyllabusImportRouter } from '../routes/syllabusImportRoutes.js';
import { UPLOAD_DIR } from '../routes/uploadRoutes.js';
import { PdfReadError } from '../services/pdfStructureService.js';
import { buildMatchKey } from '../utils/chapterStructure.js';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';
import Admin from '../models/Admin.js';
import User from '../models/User.js';
import { withOutline, empty } from './fixtures/makePdfFixtures.js';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'development';

let mongod;
let realServer;
let stubServer;
let realUrl;
let stubUrl;
let adminToken;
let studentToken;
let failWith = null;
const uploaded = [];

const listen = async (router) => {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/syllabus-import', router);
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const admin = await Admin.create({ name: 'Admin', email: 'admin@example.com', password: 'secret123' });
  adminToken = jwt.sign({ id: String(admin._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const student = await User.create({ name: 'Student', email: 'student@example.com', password: 'secret123', role: 'student' });
  studentToken = jwt.sign({ id: String(student._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

  ({ server: realServer, url: realUrl } = await listen(createSyllabusImportRouter()));
  // Same router, but detection throws whatever a test asks for: fixtures cannot
  // build an encrypted PDF or a 1500+ page one.
  ({ server: stubServer, url: stubUrl } = await listen(
    createSyllabusImportRouter({
      detect: async () => {
        throw failWith;
      },
      readTitle: async () => {
        throw failWith;
      }
    })
  ));
});

after(async () => {
  realServer?.close();
  stubServer?.close();
  for (const url of uploaded) fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(url))).catch(() => {});
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  await Syllabus.deleteMany({});
  await Subject.deleteMany({});
});

const upload = async (base, bytes, { token = adminToken, type = 'application/pdf', name = 'book.pdf' } = {}) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const res = await fetch(`${base}/api/syllabus-import/analyze`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form
  });
  const body = await res.json().catch(() => null);
  if (body?.file?.url) uploaded.push(body.file.url);
  return { status: res.status, body };
};

const uploadFile = async (base, bytes, { token = adminToken, type = 'application/pdf', name = 'book.pdf', relativePath = 'sci/book.pdf', ordinal = 0 } = {}) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  form.append('relativePath', relativePath);
  form.append('ordinal', String(ordinal));
  const res = await fetch(`${base}/api/syllabus-import/analyze-file`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form
  });
  const body = await res.json().catch(() => null);
  if (body?.file?.url) uploaded.push(body.file.url);
  return { status: res.status, body };
};

const previewMerge = async (payload, token = adminToken) => {
  const res = await fetch(`${realUrl}/api/syllabus-import/preview-merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(payload)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const handMade = {
  title: 'Revision Strategy',
  description: 'Watch this first.',
  progress: 40,
  topics: [{ name: 'How to revise', completed: true, resources: [] }],
  resources: [{ title: 'Kickoff', type: 'video', url: 'https://youtu.be/abc', provider: 'youtube', duration: '12:30' }]
};

const seed = (chapters = [handMade]) =>
  Syllabus.create({ board: 'cbse', class: '10', subjectName: 'Science', chapters });

// Raw collection contents, so a stray write of any kind shows up.
const snapshot = async () => JSON.stringify(await Syllabus.collection.find({}).toArray());

// Seeds a syllabus holding one hand-made chapter plus the three imported ones.
const seedImported = async () => {
  const syllabus = await seed();
  const { body: analysis } = await upload(realUrl, await withOutline());
  const { body: first } = await previewMerge({ syllabusId: String(syllabus._id), analysis });
  await Syllabus.updateOne({ _id: syllabus._id }, { $set: { chapters: first.merged } });
  return { syllabus, analysis };
};

describe('POST /analyze', () => {
  it('stores the PDF and returns detected chapters', async () => {
    const { status, body } = await upload(realUrl, await withOutline());
    assert.equal(status, 200);
    assert.ok(new URL(body.file.url).pathname.startsWith('/api/uploads/'));
    assert.match(body.file.fileHash, /^[0-9a-f]{64}$/);
    assert.equal(body.file.pageCount, 40);
    assert.equal(body.file.filename, 'book.pdf');
    assert.equal(body.pageCount, 40);
    assert.equal(body.detectedBy, 'outline');
    assert.equal(body.chapters.length, 3);
    assert.ok(fs.existsSync(path.join(UPLOAD_DIR, path.basename(body.file.url))));
  });

  it('writes nothing to the syllabus collection', async () => {
    await seed();
    const before = await snapshot();
    const { status } = await upload(realUrl, await withOutline());
    assert.equal(status, 200);
    assert.equal(await snapshot(), before);
  });

  it('rejects no token with exactly 401 and a real non-admin with exactly 403', async () => {
    const pdf = await withOutline();
    assert.equal((await upload(realUrl, pdf, { token: null })).status, 401);
    assert.equal((await upload(realUrl, pdf, { token: studentToken })).status, 403);
  });

  it('gives the same PDF the same fileHash every time', async () => {
    const pdf = await withOutline();
    const a = await upload(realUrl, pdf);
    const b = await upload(realUrl, pdf);
    assert.equal(a.body.file.fileHash, b.body.file.fileHash);
    assert.notEqual(a.body.file.url, b.body.file.url);
  });

  it('rejects a non-PDF upload with 400', async () => {
    const { status } = await upload(realUrl, 'hello', { type: 'text/plain', name: 'a.txt' });
    assert.equal(status, 400);
  });

  it('answers 400 with a readable message for bytes that are not a PDF', async () => {
    const { status, body } = await upload(realUrl, 'this is not a pdf');
    assert.equal(status, 400);
    assert.equal(body.message, 'This file could not be read as a PDF.');
  });

  it('answers 400, not 500, with a password message for an encrypted PDF', async () => {
    failWith = new PdfReadError('password', 'needs password');
    const { status, body } = await upload(stubUrl, await withOutline());
    assert.equal(status, 400);
    assert.match(body.message, /password/i);
  });

  it('gives each PdfReadError reason its own actionable message', async () => {
    process.env.PDF_IMPORT_MAX_PAGES = '1500';
    const messages = {};
    for (const reason of ['password', 'corrupt', 'too-large', 'timeout']) {
      failWith = new PdfReadError(reason, 'x');
      const { status, body } = await upload(stubUrl, await withOutline());
      assert.equal(status, 400, reason);
      messages[reason] = body.message;
    }
    assert.equal(new Set(Object.values(messages)).size, 4);
    assert.match(messages['too-large'], /1500/);
    assert.match(messages.timeout, /too long/i);
    assert.doesNotMatch(messages.timeout, /pages/i);
    assert.doesNotMatch(messages['too-large'], /too long/i);
  });

  it('removes the stored file when the PDF cannot be read', async () => {
    const before = new Set(fs.readdirSync(UPLOAD_DIR));
    await upload(realUrl, 'this is not a pdf');
    assert.deepEqual(new Set(fs.readdirSync(UPLOAD_DIR)), before);
  });
});

describe('POST /preview-merge', () => {
  it('classifies against a stored syllabus', async () => {
    const { syllabus, analysis } = await seedImported();
    const reduced = { ...analysis, chapters: analysis.chapters.slice(0, 2) };
    const { status, body } = await previewMerge({ syllabusId: String(syllabus._id), analysis: reduced });
    assert.equal(status, 200);
    assert.equal(body.classification.missing.length, 1);
    assert.equal(body.classification.newChapters.length, 0);
    assert.equal(body.classification.updates.length, 2);
    assert.equal(body.classification.untouched.length, 1); // the hand-made chapter
    assert.ok(Array.isArray(body.classification.skippedHandMade));
  });

  it('classifies every detected chapter as new against a syllabus with only hand-made chapters', async () => {
    const syllabus = await seed();
    const { body: analysis } = await upload(realUrl, await withOutline());
    const { body } = await previewMerge({ syllabusId: String(syllabus._id), analysis });
    assert.equal(body.classification.newChapters.length, 3);
    assert.equal(body.merged.length, 4);
  });

  it('returns a merged array that keeps the hand-made chapter', async () => {
    const { syllabus, analysis } = await seedImported();
    const { body } = await previewMerge({ syllabusId: String(syllabus._id), analysis });
    const kept = body.merged.find((c) => c.title === 'Revision Strategy');
    assert.ok(kept);
    assert.equal(kept.description, handMade.description);
    assert.equal(kept.progress, 40);
    assert.equal(kept.topics[0].name, 'How to revise');
    assert.equal(kept.topics[0].completed, true);
    assert.equal(kept.resources[0].url, handMade.resources[0].url);
    assert.equal(body.merged.length, 4);
  });

  it('honours removeMissingKeys', async () => {
    const { syllabus, analysis } = await seedImported();
    const reduced = { ...analysis, chapters: analysis.chapters.slice(0, 2) };
    const stored = await Syllabus.findById(syllabus._id).lean();
    const dropped = stored.chapters.find((c) => c.source?.importKey === analysis.chapters[2].importKey);
    assert.ok(dropped, 'the third imported chapter is stored');

    const kept = await previewMerge({ syllabusId: String(syllabus._id), analysis: reduced });
    assert.ok(kept.body.merged.some((c) => c.title === dropped.title));

    const removed = await previewMerge({
      syllabusId: String(syllabus._id),
      analysis: reduced,
      removeMissingKeys: [buildMatchKey(dropped.title)]
    });
    assert.ok(!removed.body.merged.some((c) => c.title === dropped.title));
    assert.equal(removed.body.merged.length, kept.body.merged.length - 1);
  });

  it('writes nothing', async () => {
    const { syllabus, analysis } = await seedImported();
    const before = await snapshot();
    const reduced = { ...analysis, chapters: analysis.chapters.slice(0, 1) };
    const { status, body } = await previewMerge({
      syllabusId: String(syllabus._id),
      analysis: reduced,
      removeMissingKeys: [buildMatchKey(analysis.chapters[1].title)]
    });
    assert.equal(status, 200);
    assert.ok(body.merged.length > 0);
    assert.equal(await snapshot(), before);
  });

  it('404s for an unknown or malformed syllabusId', async () => {
    const analysis = { chapters: [], file: { url: 'u', fileHash: 'h' } };
    const unknown = await previewMerge({ syllabusId: String(new mongoose.Types.ObjectId()), analysis });
    assert.equal(unknown.status, 404);
    assert.equal((await previewMerge({ syllabusId: 'nope', analysis })).status, 404);
  });

  it('400s without an analysis and rejects non-admins', async () => {
    const syllabus = await seed();
    assert.equal((await previewMerge({ syllabusId: String(syllabus._id) })).status, 400);
    assert.equal((await previewMerge({ syllabusId: String(syllabus._id), analysis: { chapters: [] } }, null)).status, 401);
    assert.equal((await previewMerge({ syllabusId: String(syllabus._id), analysis: { chapters: [] } }, studentToken)).status, 403);
  });

  // --- the form's chapters as the merge base -------------------------------
  //
  // The panel sends the chapters currently in the admin's form. That is what spec
  // §5 says the merge is computed against, and it is also what makes the route
  // work for a subject that has no stored Syllabus document yet (a synthesized
  // 'curated-…' placeholder, or a Subject that so far exists only in Subject
  // Management) — ids the form legitimately carries and `updateSyllabus` accepts.

  it('merges against the chapters in the body instead of the stored document', async () => {
    const { syllabus, analysis } = await seedImported();
    // An unsaved chapter the admin typed and has not pressed Save on yet.
    const unsaved = [{ ...handMade, title: 'Typed just now, never saved' }];
    const { status, body } = await previewMerge({
      syllabusId: String(syllabus._id),
      analysis,
      chapters: unsaved
    });
    assert.equal(status, 200);
    // The unsaved chapter survives...
    assert.ok(body.merged.some((c) => c.title === 'Typed just now, never saved'));
    // ...and the stored chapters, which are NOT the base, are not what was classified.
    assert.equal(body.classification.untouched.length, 1);
    assert.equal(body.classification.updates.length, 0);
    assert.equal(body.classification.newChapters.length, 3);
  });

  it('accepts an empty chapters array and never loads the syllabus', async () => {
    const subject = await Subject.create({
      subjectName: 'Science', subjectCode: 'SCI-10', classId: 'Class 10', board: 'CBSE'
    });
    const { body: analysis } = await upload(realUrl, await withOutline());
    const { status, body } = await previewMerge({
      syllabusId: String(subject._id),
      analysis,
      chapters: []
    });
    assert.equal(status, 200);
    assert.equal(body.classification.newChapters.length, 3);
    assert.equal(body.merged.length, 3);
  });

  it('works for a Subject id that has no stored syllabus yet', async () => {
    const subject = await Subject.create({
      subjectName: 'Science', subjectCode: 'SCI-10', classId: 'Class 10', board: 'CBSE'
    });
    const { body: analysis } = await upload(realUrl, await withOutline());
    const { status, body } = await previewMerge({ syllabusId: String(subject._id), analysis });
    assert.equal(status, 200);
    assert.equal(body.merged.length, 3);
  });

  it('400s when chapters is present but not an array', async () => {
    const subject = await Subject.create({
      subjectName: 'Science', subjectCode: 'SCI-10', classId: 'Class 10', board: 'CBSE'
    });
    const analysis = { chapters: [], file: { url: 'u', fileHash: 'h' } };
    const res = await previewMerge({ syllabusId: String(subject._id), analysis, chapters: 'nope' });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /chapters/);
  });

  it('400s, not 500, when analysis.file is missing but chapters are present', async () => {
    const { syllabus, analysis } = await seedImported();
    const { file, ...noFile } = analysis;
    const res = await previewMerge({ syllabusId: String(syllabus._id), analysis: noFile });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /file/);
  });
});

describe('analyze-file (one chapter per PDF)', () => {
  it('stores the PDF and returns a title read from inside it', async () => {
    const res = await uploadFile(realUrl, await withOutline(), {
      name: '01-real-numbers.pdf',
      relativePath: 'class10-maths/01-real-numbers.pdf'
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'Chapter 1: Real Numbers');
    assert.equal(res.body.titleSource, 'outline');
    assert.equal(res.body.file.pageCount, 40);
    assert.match(res.body.file.fileHash, /^[0-9a-f]{64}$/);
    assert.ok(res.body.importKey);
    assert.equal(res.body.relativePath, 'class10-maths/01-real-numbers.pdf');
    assert.equal(res.body.file.filename, '01-real-numbers.pdf');
  });

  it('says whether the file is a chapter or its questions, and which chapter it names', async () => {
    const send = (name) => uploadFile(realUrl, readFixture, { name, relativePath: `physics/${name}` });
    const readFixture = await empty();
    const chapter = await send('04-wave-optics.pdf');
    const questions = await send('04-wave-optics-important-questions.pdf');
    assert.equal(chapter.body.category, 'chapter');
    assert.equal(questions.body.category, 'question');
    assert.equal(questions.body.matchName, chapter.body.matchName);
  });

  it('falls back to the filename when the PDF yields no title', async () => {
    const res = await uploadFile(realUrl, await empty(), { name: '04-revision-notes.pdf' });
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'Revision Notes');
    assert.equal(res.body.titleSource, 'filename');
  });

  it('returns the same importKey for the same bytes and title', async () => {
    const bytes = await withOutline();
    const a = await uploadFile(realUrl, bytes, { name: '01-real-numbers.pdf' });
    const b = await uploadFile(realUrl, bytes, { name: '01-real-numbers.pdf' });
    assert.equal(a.body.importKey, b.body.importKey);
    assert.notEqual(a.body.file.url, b.body.file.url);
  });

  it('writes nothing to the syllabus collection', async () => {
    await Syllabus.create({
      _id: 'sys-af-1', board: 'cbse', class: '10', subjectName: 'Maths', chapters: []
    });
    const before = await Syllabus.collection.find({}).toArray();
    const res = await uploadFile(realUrl, await withOutline());
    assert.equal(res.status, 200);
    const after = await Syllabus.collection.find({}).toArray();
    assert.deepEqual(after, before);
  });

  it('rejects a non-admin with 403 and no token with 401', async () => {
    const bytes = await withOutline();
    assert.equal((await uploadFile(realUrl, bytes, { token: studentToken })).status, 403);
    assert.equal((await uploadFile(realUrl, bytes, { token: null })).status, 401);
  });

  // REVIEW FOCUS 4: one bad file must not be reported as a server fault.
  it('maps a password-protected file to 400, not 500', async () => {
    failWith = new PdfReadError('password', 'encrypted');
    const res = await uploadFile(stubUrl, await withOutline());
    assert.equal(res.status, 400);
    assert.match(res.body.message, /password/i);
    assert.equal(res.body.reason, 'password');
  });
});

describe('preview-merge with a folder analysis', () => {
  const folderAnalysis = () => ({
    detectedBy: 'folder',
    confidence: 'high',
    folderName: 'class10-science',
    warnings: [],
    chapters: [
      {
        title: 'Metals',
        importKey: 'fk-1',
        pageStart: null,
        pageEnd: null,
        file: { url: 'http://x/metals.pdf', fileHash: 'h-metals', filename: 'metals.pdf', pageCount: 22 },
        topics: []
      }
    ]
  });

  it('accepts an analysis with no top-level file when each chapter carries its own', async () => {
    const subject = await Subject.create({
      subjectName: 'Science', subjectCode: 'SCI-10', classId: 'Class 10', board: 'CBSE'
    });
    const res = await previewMerge({ syllabusId: String(subject._id), analysis: folderAnalysis() });
    assert.equal(res.status, 200, res.body?.message);
    assert.equal(res.body.merged.length, 1);
    assert.equal(res.body.merged[0].resources[0].url, 'http://x/metals.pdf');
    assert.equal(res.body.merged[0].resources[0].pageStart, null);
  });

  it('accepts a container chapter that has no file at all', async () => {
    const subject = await Subject.create({
      subjectName: 'Science', subjectCode: 'SCI-10', classId: 'Class 10', board: 'CBSE'
    });
    const analysis = folderAnalysis();
    analysis.chapters[0].file = null;
    analysis.chapters[0].topics = [
      { name: 'Properties', file: { url: 'http://x/p.pdf', fileHash: 'h-p', filename: 'p.pdf', pageCount: 4 } }
    ];
    const res = await previewMerge({ syllabusId: String(subject._id), analysis });
    assert.equal(res.status, 200, res.body?.message);
    assert.deepEqual(res.body.merged[0].resources, []);
    assert.equal(res.body.merged[0].topics[0].resources.length, 1);
  });

  it('rejects a chapter whose own file is malformed', async () => {
    const subject = await Subject.create({
      subjectName: 'Science', subjectCode: 'SCI-10', classId: 'Class 10', board: 'CBSE'
    });
    const analysis = folderAnalysis();
    analysis.chapters[0].file = { url: 'http://x/a.pdf' }; // no fileHash
    const res = await previewMerge({ syllabusId: String(subject._id), analysis });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /file/i);
  });
});
