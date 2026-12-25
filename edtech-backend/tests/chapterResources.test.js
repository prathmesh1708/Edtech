// Round-trip tests for chapter/topic study resources (video + PDF attachments).
// Run with: npm test
//
// Covers the path the admin builder and the student chapter view actually use:
// POST /api/syllabus (admin) -> stored chapters[].resources and
// chapters[].topics[].resources -> GET /api/syllabus-management/chapters/:id,
// which is what ChapterView renders from.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';

import syllabusRoutes from '../routes/syllabusRoutes.js';
import syllabusManagementRoutes from '../routes/syllabusManagementRoutes.js';
import Syllabus from '../models/Syllabus.js';
import Admin from '../models/Admin.js';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'development';

let mongod;
let server;
let baseUrl;
let adminToken;

const send = async (method, path, body, token) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body && { body: JSON.stringify(body) })
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const VIDEO = {
  title: 'Trigonometric Ratios — full lecture',
  type: 'video',
  url: 'https://www.youtube.com/watch?v=abc123XYZ',
  provider: 'youtube',
  duration: '18:42'
};
const TOPIC_PDF = {
  title: 'Ratios worksheet',
  type: 'pdf',
  url: 'https://cdn.example.com/ratios.pdf',
  provider: '',
  duration: '6 pages'
};
const CHAPTER_PDF = {
  title: 'Chapter syllabus',
  type: 'pdf',
  url: 'https://cdn.example.com/syllabus.pdf',
  provider: '',
  duration: '2 pages'
};

const payload = (overrides = {}) => ({
  board: 'cbse',
  class: '10',
  subjectName: 'Mathematics',
  chapters: [
    {
      title: 'Chapter 8: Introduction to Trigonometry',
      description: 'Ratios, identities and applications',
      progress: 0,
      resources: [CHAPTER_PDF],
      topics: [
        { name: 'Trigonometric Ratios', completed: false, resources: [VIDEO, TOPIC_PDF] },
        { name: 'Trigonometric Identities', completed: false, resources: [] }
      ]
    }
  ],
  ...overrides
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const admin = await Admin.create({ name: 'Admin', email: 'admin@example.com', password: 'secret123' });
  adminToken = jwt.sign({ id: String(admin._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const app = express();
  app.use(express.json());
  app.use('/api/syllabus', syllabusRoutes);
  app.use('/api/syllabus-management', syllabusManagementRoutes);
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  await Syllabus.deleteMany({});
});

describe('persisting resources through POST /api/syllabus', () => {
  it('stores chapter-level and topic-level resources', async () => {
    const created = await send('POST', '/api/syllabus', payload(), adminToken);
    assert.equal(created.status, 201);

    const stored = await Syllabus.findById(created.body._id);
    const chapter = stored.chapters[0];

    assert.equal(chapter.resources.length, 1);
    assert.equal(chapter.resources[0].title, 'Chapter syllabus');
    assert.equal(chapter.resources[0].type, 'pdf');

    assert.equal(chapter.topics[0].resources.length, 2);
    assert.equal(chapter.topics[0].resources[0].url, VIDEO.url);
    assert.equal(chapter.topics[0].resources[0].provider, 'youtube');
    assert.equal(chapter.topics[0].resources[0].duration, '18:42');
    assert.equal(chapter.topics[1].resources.length, 0);
  });

  it('keeps every field of the resource, not just title/type/url', async () => {
    const created = await send('POST', '/api/syllabus', payload(), adminToken);
    const stored = await Syllabus.findById(created.body._id);
    const video = stored.chapters[0].topics[0].resources[0].toObject();
    for (const key of ['title', 'type', 'url', 'provider', 'duration']) {
      assert.equal(video[key], VIDEO[key], `field '${key}' was dropped on save`);
    }
  });

  it('round-trips a resource edit through PUT /api/syllabus/:id', async () => {
    const created = await send('POST', '/api/syllabus', payload(), adminToken);
    const edited = payload();
    edited.chapters[0].topics[0].resources = [
      { ...VIDEO, title: 'Renamed lecture', duration: '20:00' }
    ];

    const put = await send('PUT', `/api/syllabus/${created.body._id}`, edited, adminToken);
    assert.equal(put.status, 200);

    const stored = await Syllabus.findById(created.body._id);
    const resources = stored.chapters[0].topics[0].resources;
    assert.equal(resources.length, 1, 'removing a resource should persist');
    assert.equal(resources[0].title, 'Renamed lecture');
    assert.equal(resources[0].duration, '20:00');
  });

  it('stores the category, fills it in when missing, and rejects an unknown one', async () => {
    const body = payload();
    body.chapters[0].resources = [
      { ...CHAPTER_PDF, title: 'Notes on asking questions', category: 'chapter' },
      { ...CHAPTER_PDF, title: 'Set A', category: 'question' },
      { ...CHAPTER_PDF, title: 'Important Questions' },
      CHAPTER_PDF
    ];
    const created = await send('POST', '/api/syllabus', body, adminToken);
    assert.equal(created.status, 201);
    const raw = await Syllabus.collection.findOne({ _id: created.body._id });
    assert.deepEqual(raw.chapters[0].resources.map((r) => r.category), ['chapter', 'question', 'question', 'chapter']);

    body.chapters[0].resources = [{ ...CHAPTER_PDF, category: 'homework' }];
    assert.notEqual((await send('POST', '/api/syllabus', body, adminToken)).status, 201);
  });

  it('accepts a subject with no chapters and a chapter with no topics', async () => {
    const empty = await send('POST', '/api/syllabus', payload({ chapters: [] }), adminToken);
    assert.equal(empty.status, 201);
    assert.deepEqual(empty.body.chapters, []);
    const bare = await send('PUT', `/api/syllabus/${empty.body._id}`, payload({ chapters: [{ title: 'Light', topics: [] }] }), adminToken);
    assert.equal(bare.status, 200);
    assert.deepEqual(bare.body.chapters[0].topics, []);
  });

  it('defaults type to pdf when the admin sends none', async () => {
    const body = payload();
    body.chapters[0].topics[0].resources = [{ title: 'Untyped', url: 'https://x.test/a.pdf' }];
    const created = await send('POST', '/api/syllabus', body, adminToken);
    const stored = await Syllabus.findById(created.body._id);
    assert.equal(stored.chapters[0].topics[0].resources[0].type, 'pdf');
  });
});

describe('GET /api/syllabus-management/chapters/:id', () => {
  const createAndGetChapter = async (body = payload()) => {
    const created = await send('POST', '/api/syllabus', body, adminToken);
    const stored = await Syllabus.findById(created.body._id);
    const chapterId = String(stored.chapters[0]._id);
    return send('GET', `/api/syllabus-management/chapters/${chapterId}`, undefined, adminToken);
  };

  it('returns the chapter resources the student sidebar renders', async () => {
    const res = await createAndGetChapter();
    assert.equal(res.status, 200);
    assert.equal(res.body.resources.length, 1);
    assert.equal(res.body.resources[0].title, 'Chapter syllabus');
    assert.equal(res.body.resources[0].url, CHAPTER_PDF.url);
  });

  it('returns per-topic resources alongside the topic name', async () => {
    const res = await createAndGetChapter();
    const [first, second] = res.body.topics;

    assert.equal(first.name, 'Trigonometric Ratios');
    assert.equal(first.resources.length, 2);
    assert.equal(first.resources[0].type, 'video');
    assert.equal(first.resources[0].url, VIDEO.url);
    assert.equal(first.resources[1].type, 'pdf');

    // A topic with nothing attached must still come back with an array, so the
    // student view can map over it without a guard.
    assert.ok(Array.isArray(second.resources));
    assert.equal(second.resources.length, 0);
  });

  it('tells the student page which files are question PDFs, for older rows too', async () => {
    const chapterId = new mongoose.Types.ObjectId();
    await Syllabus.collection.insertOne({
      _id: 'sys-old-import', board: 'cbse', class: '12', subjectName: 'Physics',
      chapters: [{
        _id: chapterId,
        title: 'Wave Optics',
        resources: [{ title: 'Wave Optics', type: 'pdf', url: '/a.pdf' }],
        topics: [{ name: 'Important Questions and PYQs', resources: [{ title: 'Important Questions and PYQs', type: 'pdf', url: '/q.pdf' }] }]
      }]
    });
    const res = await send('GET', `/api/syllabus-management/chapters/${chapterId}`, undefined, adminToken);
    assert.equal(res.body.resources[0].category, 'chapter');
    assert.equal(res.body.topics[0].resources[0].category, 'question');
  });

  it('still carries the topic id and completion flag', async () => {
    const res = await createAndGetChapter();
    const topic = res.body.topics[0];
    assert.ok(topic._id, 'topic id is needed as the React key and for progress');
    assert.equal(topic.completed, false);
  });

  it('serves a chapter saved before resources existed', async () => {
    // Legacy shape: no resources key anywhere, and topics as bare objects.
    const legacy = await Syllabus.collection.insertOne({
      _id: 'sys-legacy-1',
      board: 'cbse',
      class: '10',
      subjectName: 'Science',
      chapters: [{
        _id: new mongoose.Types.ObjectId(),
        title: 'Chapter 1: Light',
        description: '',
        progress: 0,
        topics: [{ _id: new mongoose.Types.ObjectId(), name: 'Reflection', completed: false }]
      }]
    });
    const chapterId = String(
      (await Syllabus.findById(legacy.insertedId)).chapters[0]._id
    );

    const res = await send('GET', `/api/syllabus-management/chapters/${chapterId}`, undefined, adminToken);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.resources, []);
    assert.deepEqual(res.body.topics[0].resources, []);
    assert.equal(res.body.topics[0].name, 'Reflection');
  });
});
