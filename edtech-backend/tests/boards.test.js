// Dynamic Education Boards CRUD, ordering, subjectCount, rename cascade, and restore tests.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';

import syllabusManagementRoutes from '../routes/syllabusManagementRoutes.js';
import syllabusRoutes from '../routes/syllabusRoutes.js';
import { notFound, errorHandler } from '../middleware/errorMiddleware.js';
import Admin from '../models/Admin.js';
import Board from '../models/Board.js';
import Subject from '../models/Subject.js';
import Syllabus from '../models/Syllabus.js';
import Chapter from '../models/Chapter.js';
import EducationalMaterial from '../models/EducationalMaterial.js';

process.env.JWT_SECRET = 'test-boards-jwt-secret';
process.env.NODE_ENV = 'test';

let mongod;
let server;
let baseUrl;
let adminToken;

const send = async (method, path, body, token) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => undefined);
  return { status: res.status, json };
};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const admin = await Admin.create({ name: 'Admin', email: 'boardadmin@example.com', password: 'password123' });
  adminToken = jwt.sign({ id: String(admin._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const app = express();
  app.use(express.json());
  app.use('/api/syllabus-management', syllabusManagementRoutes);
  app.use('/api/syllabus', syllabusRoutes);
  app.use(notFound);
  app.use(errorHandler);

  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    Board.deleteMany({}),
    Subject.deleteMany({}),
    Syllabus.deleteMany({}),
    Chapter.deleteMany({}),
    EducationalMaterial.deleteMany({}),
  ]);
});

describe('dynamic education boards management', () => {
  it('returns boards in canonical grouped order with accurate subjectCount', async () => {
    await Board.create([
      { boardName: 'UP Board', boardType: 'State Board', stateName: 'Uttar Pradesh', stateCode: 'UP' },
      { boardName: 'IB', boardType: 'International' },
      { boardName: 'ICSE', boardType: 'National' },
      { boardName: 'CBSE', boardType: 'National' },
      { boardName: 'Kerala Board', boardType: 'State Board', stateName: 'Kerala', stateCode: 'KL' },
    ]);
    await Subject.create({ subjectName: 'Math', subjectCode: 'M1', board: 'CBSE', classId: 'Class 10' });
    await Syllabus.create({ board: 'cbse', class: '10', subjectName: 'Math', status: 'Published' });
    await Subject.create({ subjectName: 'Malayalam', subjectCode: 'ML1', board: 'Kerala Board', classId: 'Class 10' });

    const res = await send('GET', '/api/syllabus-management/boards');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.map((b) => b.boardName), ['CBSE', 'ICSE', 'IB', 'UP Board', 'Kerala Board']);
    assert.equal(res.json.find((b) => b.boardName === 'CBSE').subjectCount, 2);
    assert.equal(res.json.find((b) => b.boardName === 'Kerala Board').subjectCount, 1);
  });

  it('creates a custom board, cascades rename to subjects/chapters/materials/syllabus, and restores after soft-delete', async () => {
    const created = await send('POST', '/api/syllabus-management/boards', {
      boardName: 'NIOS',
      code: 'NIOS-IND',
      boardType: 'National',
    }, adminToken);
    assert.equal(created.status, 201);

    // Duplicate active name returns 400
    const dup = await send('POST', '/api/syllabus-management/boards', { boardName: 'nios' }, adminToken);
    assert.equal(dup.status, 400);

    // Create linked Subject, Syllabus, Chapter, Material
    const subj = await Subject.create({ subjectName: 'Physics', subjectCode: 'PHY-10', board: 'NIOS', classId: 'Class 10' });
    const syl = await Syllabus.create({ board: 'nios', class: '10', subjectName: 'Physics', status: 'Published' });
    const chap = await Chapter.create({ chapterName: 'Motion', board: 'NIOS', classId: 'Class 10', subject: 'Physics' });
    const mat = await EducationalMaterial.create({ materialTitle: 'Notes', board: 'NIOS', classId: 'Class 10', subject: 'Physics' });

    // Rename board -> cascades everywhere
    const renamed = await send('PUT', `/api/syllabus-management/boards/${created.json._id}`, {
      boardName: 'NIOS Open School',
    }, adminToken);
    assert.equal(renamed.status, 200);

    assert.equal((await Subject.findById(subj._id)).board, 'NIOS Open School');
    assert.equal((await Chapter.findById(chap._id)).board, 'NIOS Open School');
    assert.equal((await EducationalMaterial.findById(mat._id)).board, 'NIOS Open School');
    assert.equal((await Syllabus.findById(syl._id)).board, 'nios open school');

    // Soft-delete reports affectedSubjects and hides from GET
    const del = await send('DELETE', `/api/syllabus-management/boards/${created.json._id}`, undefined, adminToken);
    assert.equal(del.status, 200);
    assert.equal(del.json.affectedSubjects, 1);
    const listAfterDel = await send('GET', '/api/syllabus-management/boards');
    assert.equal(listAfterDel.json.length, 0);

    // Re-creating restores the soft-deleted record cleanly (no E11000)
    const restored = await send('POST', '/api/syllabus-management/boards', {
      boardName: 'NIOS Open School',
      boardType: 'National',
    }, adminToken);
    assert.equal(restored.status, 201);
    assert.equal(String(restored.json._id), String(created.json._id));
  });
});
