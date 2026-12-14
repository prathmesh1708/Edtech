// Syllabus class-scoping regression tests. Run with: npm test
//
// Covers the defect where opening the Class 1 syllabus returned Class 10 Mathematics and
// Science, and where any unresolvable id rendered Class 10 "Real Numbers / Polynomials".
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import syllabusRoutes from '../routes/syllabusRoutes.js';
import {
  normClass,
  classMatchRegex,
  buildDefaultSubjects,
  resolveCuratedId,
} from '../controllers/syllabusController.js';
import Syllabus from '../models/Syllabus.js';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'development';

let mongod;
let server;
let baseUrl;

const get = async (path) => {
  const res = await fetch(`${baseUrl}${path}`);
  return { status: res.status, body: await res.json().catch(() => null) };
};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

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

// ---- Unit level: the regex that caused the bug ----

describe('normClass', () => {
  it('parses the class number', () => {
    assert.equal(normClass('1'), '1');
    assert.equal(normClass('Class 1'), '1');
    assert.equal(normClass(10), '10');
  });

  it('returns null instead of silently defaulting to Class 10', () => {
    for (const bad of [undefined, null, '', '   ', 'abc', '0', '13', '99']) {
      assert.equal(normClass(bad), null, `expected null for ${JSON.stringify(bad)}`);
    }
  });
});

describe('classMatchRegex', () => {
  it('does not let Class 1 match Class 10, 11 or 12', () => {
    const re = classMatchRegex('1');
    assert.ok(re.test('1'));
    assert.ok(re.test('Class 1'));
    assert.ok(re.test('1st'));
    for (const other of ['10', '11', '12', 'Class 10', 'Class 12']) {
      assert.equal(re.test(other), false, `Class 1 must not match ${other}`);
    }
  });

  it('matches only its own class for every class 1-12', () => {
    for (let n = 1; n <= 12; n += 1) {
      const re = classMatchRegex(String(n));
      for (let m = 1; m <= 12; m += 1) {
        assert.equal(
          re.test(String(m)),
          n === m,
          `class ${n} regex vs value ${m}`
        );
        assert.equal(re.test(`Class ${m}`), n === m, `class ${n} regex vs 'Class ${m}'`);
      }
    }
  });
});

// ---- Route level ----

describe('GET /api/syllabus?class=', () => {
  const seedRows = [
    { board: 'cbse', class: '10', subjectName: 'Mathematics', subjectCode: 'MATH-10', status: 'Published', chapters: [{ title: 'Chapter 1: Real Numbers' }] },
    { board: 'cbse', class: '10', subjectName: 'Science', subjectCode: 'SCI-10', status: 'Published', chapters: [{ title: 'Chapter 1: Chemical Reactions and Equations' }] },
    { board: 'cbse', class: '11', subjectName: 'Physics', subjectCode: 'PHY-11', status: 'Published', chapters: [] },
    { board: 'cbse', class: '12', subjectName: 'Accountancy', subjectCode: 'ACC-12', status: 'Published', chapters: [] },
    { board: 'cbse', class: '1', subjectName: 'Mathematics', subjectCode: 'MATH-1', status: 'Published', chapters: [{ title: 'Chapter 1: Shapes and Space' }] },
  ];

  it('returns only Class 1 rows for a Class 1 request', async () => {
    await Syllabus.insertMany(seedRows);
    const { status, body } = await get('/api/syllabus?board=cbse&class=1');

    assert.equal(status, 200);
    assert.ok(Array.isArray(body) && body.length > 0, 'expected results');
    for (const row of body) {
      assert.equal(String(row.class), '1', `got Class ${row.class} for a Class 1 request`);
    }
    const titles = body.flatMap((r) => (r.chapters || []).map((c) => c.title)).join(' | ');
    assert.ok(!/Real Numbers|Polynomials|Chemical Reaction/i.test(titles),
      `Class 10 chapters leaked into Class 1: ${titles}`);
  });

  it('scopes every class 1-12 to itself', async () => {
    await Syllabus.insertMany(seedRows);
    for (let n = 1; n <= 12; n += 1) {
      const { body } = await get(`/api/syllabus?board=cbse&class=${n}`);
      for (const row of body) {
        assert.equal(String(row.class), String(n), `class=${n} returned Class ${row.class}`);
      }
    }
  });

  it('synthesizes placeholders for the requested class, not Class 10', async () => {
    const { status, body } = await get('/api/syllabus?board=cbse&class=3');
    assert.equal(status, 200);
    assert.ok(body.length > 0);
    for (const row of body) {
      assert.equal(String(row.class), '3');
      assert.ok(!/-10\b/.test(row.subjectCode || ''), `stale code ${row.subjectCode}`);
    }
  });
});

describe('GET /api/syllabus/:id', () => {
  it('404s on a malformed id instead of serving Class 10 Mathematics', async () => {
    const { status, body } = await get('/api/syllabus/not-a-real-id');
    assert.equal(status, 404);
    assert.ok(!/Mathematics/i.test(JSON.stringify(body)),
      'an unknown id must not resolve to a subject');
  });

  it('404s on a valid but unknown ObjectId', async () => {
    const { status } = await get(`/api/syllabus/${new mongoose.Types.ObjectId()}`);
    assert.equal(status, 404);
  });

  it('resolves a synthesized curated id back to its own board and class', async () => {
    const generated = buildDefaultSubjects('cbse', '1', 'CBSE');
    const target = generated[1]; // Science
    const { status, body } = await get(`/api/syllabus/${target._id}`);

    assert.equal(status, 200);
    assert.equal(String(body.class), '1');
    assert.equal(body.subjectName, target.subjectName);
    assert.ok(!/Real Numbers|Polynomials/i.test(JSON.stringify(body.chapters)));
  });

  it('returns the requested subject, never the first seed entry', async () => {
    const row = await Syllabus.create({
      board: 'cbse', class: '7', subjectName: 'Geography', subjectCode: 'GEO-7',
      status: 'Published', chapters: [{ title: 'Chapter 1: Environment' }],
    });
    const { status, body } = await get(`/api/syllabus/${row._id}`);
    assert.equal(status, 200);
    assert.equal(body.subjectName, 'Geography');
    assert.equal(String(body.class), '7');
  });
});

describe('resolveCuratedId', () => {
  it('rejects ids outside classes 1-12', () => {
    assert.equal(resolveCuratedId('curated-cbse-13-0'), null);
    assert.equal(resolveCuratedId('curated-cbse-0-0'), null);
    assert.equal(resolveCuratedId('nonsense'), null);
  });

  it('round-trips a generated id', () => {
    const [first] = buildDefaultSubjects('mp', '5', 'MP Board');
    const resolved = resolveCuratedId(first._id);
    assert.equal(resolved.subjectName, first.subjectName);
    assert.equal(String(resolved.class), '5');
  });
});
