// Round-trip tests for page ranges and import provenance on syllabus chapters/resources.
// Run with: node --test tests/syllabusImportSchema.test.js
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';

import syllabusRoutes from '../routes/syllabusRoutes.js';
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

const base = (chapter) => ({
  board: 'cbse',
  class: '10',
  subjectName: 'Mathematics',
  chapters: [chapter]
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const admin = await Admin.create({ name: 'Admin', email: 'admin@example.com', password: 'secret123' });
  adminToken = jwt.sign({ id: String(admin._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const app = express();
  app.use(express.json());
  app.use('/api/syllabus', syllabusRoutes);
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

describe('page ranges and import provenance', () => {
  it('stores page ranges and import provenance through POST then GET /api/syllabus', async () => {
    const created = await send('POST', '/api/syllabus', base({
      title: 'Trigonometry',
      source: { kind: 'pdf-import', importKey: 'k1', fileHash: 'h1', detectedBy: 'outline' },
      resources: [{
        title: 'Book', type: 'pdf', url: 'https://cdn.example.com/book.pdf',
        pageStart: 41, pageEnd: 62,
        source: { kind: 'pdf-import', importKey: 'k1' }
      }]
    }), adminToken);
    assert.equal(created.status, 201);

    const got = await send('GET', `/api/syllabus/${created.body._id}`, null, adminToken);
    assert.equal(got.status, 200);
    const chapter = got.body.chapters[0];
    assert.equal(chapter.source.kind, 'pdf-import');
    assert.equal(chapter.source.importKey, 'k1');
    assert.equal(chapter.source.fileHash, 'h1');
    assert.equal(chapter.source.detectedBy, 'outline');
    assert.equal(chapter.resources[0].pageStart, 41);
    assert.equal(chapter.resources[0].pageEnd, 62);
    assert.equal(chapter.resources[0].source.kind, 'pdf-import');
    assert.equal(chapter.resources[0].source.importKey, 'k1');
  });

  it('a chapter saved without source is valid and reads back with empty kind', async () => {
    const created = await send('POST', '/api/syllabus', base({
      title: 'Hand made',
      resources: [{ title: 'Notes', type: 'pdf', url: 'https://cdn.example.com/n.pdf' }]
    }), adminToken);
    assert.equal(created.status, 201);

    const got = await send('GET', `/api/syllabus/${created.body._id}`, null, adminToken);
    const chapter = got.body.chapters[0];
    assert.equal(chapter.source.kind, '');
    assert.equal(chapter.source.importedAt, null);
    assert.equal(chapter.resources[0].pageStart, null);
    assert.equal(chapter.resources[0].pageEnd, null);
  });
});
