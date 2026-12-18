// Admin -> student flow regressions. Run with: npm test
// Mounts the real route files and the real error middleware on a fresh express app
// with an in-memory MongoDB. Each test pins a defect found in the end-to-end audit.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import authRoutes from '../routes/authRoutes.js';
import studentRoutes from '../routes/studentRoutes.js';
import syllabusRoutes from '../routes/syllabusRoutes.js';
import syllabusManagementRoutes from '../routes/syllabusManagementRoutes.js';
import notificationRoutes from '../routes/notificationRoutes.js';
import analyticsRoutes from '../routes/analyticsRoutes.js';
import { notFound, errorHandler } from '../middleware/errorMiddleware.js';
import User from '../models/User.js';
import Admin from '../models/Admin.js';
import Todo from '../models/Todo.js';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';
import Chapter from '../models/Chapter.js';
import EducationalMaterial from '../models/EducationalMaterial.js';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'test';

let mongod;
let server;
let baseUrl;
let student;
let other;
let studentToken;
let otherToken;
let adminToken;

const sign = (id) => jwt.sign({ id: String(id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
const send = async (method, path, body, token) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json;
  try { json = await res.json(); } catch { json = undefined; }
  return { status: res.status, json };
};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  student = await User.create({ name: 'Aarav', email: 'aarav@example.com', password: 'secret123', classId: '10', board: 'CBSE' });
  other = await User.create({ name: 'Meera', email: 'meera@example.com', password: 'secret123', classId: '9', board: 'CBSE' });
  const admin = await Admin.create({ name: 'Admin', email: 'admin@example.com', password: 'secret123' });
  studentToken = sign(student._id);
  otherToken = sign(other._id);
  adminToken = sign(admin._id);

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/student', studentRoutes);
  app.use('/api/syllabus', syllabusRoutes);
  app.use('/api/syllabus-management', syllabusManagementRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/analytics', analyticsRoutes);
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

describe('registration and sign-in', () => {
  it('never creates an admin from the public sign-up form', async () => {
    const res = await send('POST', '/api/auth/register', { name: 'Mallory', email: 'mallory@example.com', password: 'secret123', role: 'admin' });
    assert.notEqual(res.json?.role, 'admin');
    assert.equal(await Admin.countDocuments({ email: 'mallory@example.com' }), 0);
    if (res.json?.token) assert.equal((await send('GET', '/api/student/admin', null, res.json.token)).status, 403);
  });

  it('accepts real-world emails (long TLDs, plus addressing) and answers bad ones with 400', async () => {
    const ok = await send('POST', '/api/auth/register', { name: 'Riya', email: 'riya+study@school.academy', password: 'secret123' });
    assert.equal(ok.status, 201, ok.json?.message);
    const bad = await send('POST', '/api/auth/register', { name: 'Bad', email: 'not-an-email', password: 'secret123' });
    assert.equal(bad.status, 400);
  });

  it('keeps the city entered on the sign-up form', async () => {
    const res = await send('POST', '/api/auth/register', { name: 'Kabir', phone: '9876501234', password: 'secret123', city: 'Indore' });
    assert.equal(res.status, 201);
    assert.equal((await User.findById(res.json._id)).city, 'Indore');
  });

  it('lets a signed-in user update their own profile', async () => {
    const res = await send('PUT', '/api/auth/profile', { name: 'Aarav S', classId: '9', board: 'ICSE' }, studentToken);
    assert.equal(res.status, 200, res.json?.message);
    assert.equal(res.json.name, 'Aarav S');
    const saved = await User.findById(student._id);
    assert.equal(saved.classId, '9');
    assert.equal(saved.board, 'ICSE');
    const taken = await send('PUT', '/api/auth/profile', { email: 'MEERA@example.com' }, studentToken);
    assert.equal(taken.status, 400);
    // Account-control fields are the admin's, never the user's own.
    await send('PUT', '/api/auth/profile', { role: 'admin', status: 'Active', emailVerified: false }, studentToken);
    const after = await User.findById(student._id);
    assert.equal(after.role, 'student');
    assert.equal(after.emailVerified, true);
    await User.updateOne({ _id: student._id }, { name: 'Aarav', classId: '10', board: 'CBSE' });
  });

  it('lets an admin update their own profile', async () => {
    const res = await send('PUT', '/api/auth/profile', { name: 'Head Admin', phone: '9999912345' }, adminToken);
    assert.equal(res.status, 200, res.json?.message);
    assert.equal(res.json.role, 'admin');
    const saved = await Admin.findOne({ email: 'admin@example.com' });
    assert.equal(saved.name, 'Head Admin');
    assert.equal(saved.phone, '9999912345');
  });

  it('shuts a blocked student out, including sessions that are already open', async () => {
    const blocked = await User.create({ name: 'Blocked', email: 'blocked@example.com', phone: '9876598765', password: 'secret123', status: 'Blocked' });
    const login = await send('POST', '/api/auth/login', { email: 'blocked@example.com', password: 'secret123' });
    assert.equal(login.status, 403);
    assert.equal((await send('GET', '/api/student/todos', null, sign(blocked._id))).status, 403);
    process.env.ENABLE_DEV_OTP = 'true';
    try {
      assert.equal((await send('POST', '/api/auth/verify-otp', { phone: '9876598765', otp: '1234' })).status, 403);
    } finally {
      delete process.env.ENABLE_DEV_OTP;
    }
    await User.updateOne({ _id: blocked._id }, { status: 'Active' });
    assert.equal((await send('POST', '/api/auth/login', { email: 'blocked@example.com', password: 'secret123' })).status, 200);
  });

  it('never accepts the fixed development OTP on a production server', async () => {
    await User.create({ name: 'Otp', phone: '9876567890', password: 'secret123' });
    process.env.ENABLE_DEV_OTP = 'true';
    process.env.NODE_ENV = 'production';
    try {
      assert.equal((await send('POST', '/api/auth/verify-otp', { phone: '9876567890', otp: '1234' })).status, 501);
      assert.equal((await send('POST', '/api/auth/send-otp', { phone: '9876567890' })).status, 501);
    } finally {
      process.env.NODE_ENV = 'test';
      delete process.env.ENABLE_DEV_OTP;
    }
  });

  it('answers a malformed JSON body with 400', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":' });
    assert.equal(res.status, 400);
  });
});

describe('admin student management', () => {
  it('answers a malformed id with 400 instead of 500', async () => {
    assert.equal((await send('PUT', '/api/student/admin/not-an-id', { name: 'x' }, adminToken)).status, 400);
  });

  it('refuses to enroll an email that exists in another letter case', async () => {
    assert.equal((await send('POST', '/api/student/admin', { name: 'Dup', email: 'AARAV@Example.com' }, adminToken)).status, 400);
  });

  it("refuses to give a student an email another account already uses", async () => {
    const ishaan = await User.create({ name: 'Ishaan', email: 'ishaan@example.com', password: 'secret123' });
    assert.equal((await send('PUT', `/api/student/admin/${ishaan._id}`, { email: 'MEERA@example.com' }, adminToken)).status, 400);
    assert.equal((await User.findById(ishaan._id)).email, 'ishaan@example.com');
  });
});

describe('todos', () => {
  it("cannot be read, toggled or deleted by another student", async () => {
    const todo = await Todo.create({ user: student._id, text: 'Mine' });
    assert.equal((await send('PUT', `/api/student/todos/${todo._id}`, null, otherToken)).status, 404);
    assert.equal((await send('DELETE', `/api/student/todos/${todo._id}`, null, otherToken)).status, 404);
    const stored = await Todo.findById(todo._id);
    assert.ok(stored, 'todo was deleted by another student');
    assert.equal(stored.completed, false, 'todo was toggled by another student');
  });

  it('report a missing todo as 404 instead of a fake success', async () => {
    assert.equal((await send('PUT', '/api/student/todos/0123456789abcdef01234567', null, studentToken)).status, 404);
  });

  it('stay deleted, and a new account gets no invented tasks or activity history', async () => {
    const fresh = await User.create({ name: 'Fresh', email: 'fresh@example.com', password: 'secret123' });
    const token = sign(fresh._id);
    const first = await send('GET', '/api/student/todos', null, token);
    for (const t of first.json) await send('DELETE', `/api/student/todos/${t.id}`, null, token);
    assert.deepEqual((await send('GET', '/api/student/todos', null, token)).json, []);
    const dash = await send('GET', '/api/student/dashboard', null, token);
    assert.deepEqual(dash.json.todos, []);
    assert.deepEqual(dash.json.activities, []);
  });
});

describe('syllabus content (admin -> student)', () => {
  it('editing or deleting one class\'s subject leaves same-named subjects of other classes alone', async () => {
    await Syllabus.create({ _id: 'sys-math-9', board: 'cbse', class: '9', subjectName: 'Mathematics', chapters: [{ title: 'Number Systems' }] });
    const created = await send('POST', '/api/syllabus-management/subjects', { subjectName: 'Mathematics', subjectCode: 'M10', board: 'CBSE', classId: 'Class 10' }, adminToken);
    assert.equal(created.status, 201);
    await send('PUT', `/api/syllabus-management/subjects/${created.json._id}`, { color: '#123456' }, adminToken);
    let row = await Syllabus.findById('sys-math-9');
    assert.equal(row.class, '9');
    assert.notEqual(row.color, '#123456');
    await send('DELETE', `/api/syllabus-management/subjects/${created.json._id}`, null, adminToken);
    row = await Syllabus.findById('sys-math-9');
    assert.ok(row, 'Class 9 Mathematics was deleted along with Class 10');
    assert.equal(await Syllabus.countDocuments({ subjectName: 'Mathematics', class: '10' }), 0);
  });

  it('renaming a subject renames what students see', async () => {
    const created = await send('POST', '/api/syllabus-management/subjects', { subjectName: 'Geography', subjectCode: 'G8', board: 'CBSE', classId: 'Class 8' }, adminToken);
    await send('PUT', `/api/syllabus-management/subjects/${created.json._id}`, { subjectName: 'Geography & Maps' }, adminToken);
    const names = (await send('GET', '/api/syllabus?board=cbse&class=8')).json.map((s) => s.subjectName);
    assert.ok(names.includes('Geography & Maps'));
    assert.ok(!names.includes('Geography'));
  });

  it('a deleted syllabus disappears for students and is not served from memory', async () => {
    const made = await send('POST', '/api/syllabus', { board: 'cbse', class: '7', subjectName: 'Robotics' }, adminToken);
    assert.equal(made.status, 201);
    assert.equal((await send('DELETE', `/api/syllabus/${made.json._id}`, null, adminToken)).status, 200);
    const names = (await send('GET', '/api/syllabus?board=cbse&class=7')).json.map((s) => s.subjectName);
    assert.ok(!names.includes('Robotics'), 'synced Subject row brought it back');
    assert.equal((await send('GET', `/api/syllabus/${made.json._id}`)).status, 404);

    const ghost = await send('POST', '/api/syllabus', { board: 'cbse', class: '7', subjectName: 'Ghost' }, adminToken);
    await Syllabus.deleteOne({ _id: ghost.json._id });
    assert.equal((await send('GET', `/api/syllabus/${ghost.json._id}`)).status, 404);
    assert.equal((await send('DELETE', '/api/syllabus/sys-missing', null, adminToken)).status, 404);
  });

  it('a subject marked "Draft (Hidden)" is hidden from students but not from admins', async () => {
    const draft = await send('POST', '/api/syllabus', { board: 'cbse', class: '6', subjectName: 'Secret Lab', status: 'Draft' }, adminToken);
    assert.equal(draft.status, 201);
    const names = async (token) => (await send('GET', '/api/syllabus?board=cbse&class=6', null, token)).json.map((s) => s.subjectName);
    assert.ok(!(await names(studentToken)).includes('Secret Lab'), 'student saw a draft');
    assert.ok(!(await names()).includes('Secret Lab'), 'anonymous visitor saw a draft');
    assert.ok((await names(adminToken)).includes('Secret Lab'), 'admins must still see drafts');
    assert.equal((await send('GET', `/api/syllabus/${draft.json._id}`, null, studentToken)).status, 404);
    assert.equal((await send('GET', `/api/syllabus/${draft.json._id}`, null, adminToken)).status, 200);
  });

  it('renaming in the syllabus editor renames what students see', async () => {
    const made = await send('POST', '/api/syllabus', { board: 'cbse', class: '5', subjectName: 'EVS' }, adminToken);
    // The editor sends the whole record back.
    const saved = await send('PUT', `/api/syllabus/${made.json._id}`, { ...made.json, subjectName: 'Environmental Studies' }, adminToken);
    assert.equal(saved.status, 200);
    const names = (await send('GET', '/api/syllabus?board=cbse&class=5')).json.map((s) => s.subjectName);
    assert.ok(names.includes('Environmental Studies'));
    assert.ok(!names.includes('EVS'), names.join('|'));
  });

  it('refuses bad saves instead of faking success', async () => {
    const bad = await send('POST', '/api/syllabus', { board: 'cbse', class: '7', subjectName: 'Bogus Status', status: 'Bogus' }, adminToken);
    assert.equal(bad.status, 400);
    const names = (await send('GET', '/api/syllabus?board=cbse&class=7', null, adminToken)).json.map((s) => s.subjectName);
    assert.ok(!names.includes('Bogus Status'));
    assert.equal((await send('PUT', '/api/syllabus/sys-missing', { description: 'x' }, adminToken)).status, 404);
  });

  it('deleting every row of a board does not bring the demo rows back', async () => {
    await send('GET', '/api/syllabus?board=mp&class=10');
    await Syllabus.deleteMany({ board: 'mp' });
    await send('GET', '/api/syllabus?board=mp&class=10');
    assert.equal(await Syllabus.countDocuments({ board: 'mp' }), 0);
  });

  it('an admin can delete a subject that exists only in Subject Management', async () => {
    const art = await Subject.create({ subjectName: 'Art', subjectCode: 'ART-4', board: 'CBSE', classId: 'Class 4' });
    const listed = async () => (await send('GET', '/api/syllabus?board=cbse&class=4', null, adminToken)).json;
    assert.ok((await listed()).some((s) => String(s._id) === String(art._id)));
    assert.equal((await send('DELETE', `/api/syllabus/${art._id}`, null, adminToken)).status, 200);
    assert.ok(!(await listed()).some((s) => s.subjectName === 'Art'), 'deleted subject still listed');
  });

  it('deleting a syllabus subject removes its Subject Management twin too and keeps it gone for admins and students', async () => {
    const listed = async (cls, token) =>
      (await send('GET', `/api/syllabus?board=cbse&class=${cls}`, null, token)).json;

    const created4 = await send('POST', '/api/syllabus', {
      board: 'cbse',
      class: '4',
      subjectName: 'Environmental Studies',
      subjectCode: 'EVS-4',
    }, adminToken);
    assert.equal(created4.status, 201);

    await send('POST', '/api/syllabus', {
      board: 'cbse',
      class: '5',
      subjectName: 'Environmental Studies',
      subjectCode: 'EVS-5',
    }, adminToken);

    assert.equal((await send('DELETE', `/api/syllabus/${created4.json._id}`, null, adminToken)).status, 200);

    const names = async (cls, token) => (await listed(cls, token)).map((s) => s.subjectName);
    assert.ok(!(await names(4, adminToken)).includes('Environmental Studies'), 'still listed for the admin');
    assert.ok(!(await names(4, null)).includes('Environmental Studies'), 'still listed for students');

    // A filter must not resurrect it, and another class must keep its own copy.
    const searched = (await send('GET', `/api/syllabus?board=cbse&class=4&search=${encodeURIComponent('Environmental Studies')}`, null, adminToken)).json;
    assert.ok(!searched.map((s) => s.subjectName).includes('Environmental Studies'), 'search resurrected it');
    assert.ok((await names(5, adminToken)).includes('Environmental Studies'), 'deleting Class 4 took Class 5 with it');
    assert.equal((await send('GET', `/api/syllabus/${created4.json._id}`, null, adminToken)).status, 404);
  });

  it('chapter lookups answer 404 for ids that are not chapters', async () => {
    await send('POST', '/api/syllabus-management/chapters', {
      chapterName: 'Lookup Probe Chapter', chapterNumber: 1, subject: 'Mathematics', board: 'CBSE', classId: 'Class 10'
    }, adminToken);
    assert.ok(await Chapter.countDocuments() > 0);
    assert.equal((await send('GET', '/api/syllabus-management/chapters/0123456789abcdef01234567')).status, 404);
    assert.equal((await send('GET', '/api/syllabus-management/chapters/ch-def-x-1')).status, 404);
    assert.equal((await send('PUT', '/api/syllabus-management/chapters/0123456789abcdef01234567', { chapterName: 'Ghost' }, adminToken)).status, 404);
  });

  it('the dashboard finds subjects for every board/class spelling an account can hold', async () => {
    await Syllabus.create({ _id: 'sys-sci-9', board: 'cbse', class: '9', subjectName: 'Science', chapters: [{ title: 'Matter' }] });
    await Syllabus.create({ _id: 'sys-state-12', board: 'state', class: '12', subjectName: 'Physics', chapters: [{ title: 'Optics' }] });
    const enrolled = await User.create({ name: 'Enrolled', email: 'enrolled@example.com', password: 'secret123', classId: 'Class 9', board: 'CBSE' });
    // Saved before `status` existed: no such field, and it is published.
    await Syllabus.collection.insertOne({ _id: 'sys-legacy-9', board: 'cbse', class: '9', subjectName: 'Legacy Civics', chapters: [] });
    const dash = await send('GET', '/api/student/dashboard?board=CBSE&class=Class%209', null, sign(enrolled._id));
    assert.ok(dash.json.subjects.some((s) => s.name === 'Science'), JSON.stringify(dash.json.subjects));
    assert.ok(dash.json.subjects.some((s) => s.name === 'Legacy Civics'), 'legacy row without status missing');
    const stateKid = await User.create({ name: 'State', phone: '9876512345', password: 'secret123', classId: '12', board: 'State Board' });
    const dash2 = await send('GET', '/api/student/dashboard?board=State%20Board&class=12', null, sign(stateKid._id));
    assert.ok(dash2.json.subjects.some((s) => s.name === 'Physics'), JSON.stringify(dash2.json.subjects));
  });
});

describe('educational materials', () => {
  it('students only see published, non-private material; approval publishes it', async () => {
    const mk = (body) => send('POST', '/api/syllabus-management/educational-materials', body, adminToken);
    await mk({ materialTitle: 'Live notes', status: 'Published' });
    await mk({ materialTitle: 'Secret draft', status: 'Draft', visibility: 'Private' });
    await mk({ materialTitle: 'Needs review', status: 'Pending Review' });
    const titles = async (token) => (await send('GET', '/api/syllabus-management/educational-materials', null, token)).json.map((m) => m.materialTitle);

    let seen = await titles(studentToken);
    assert.ok(seen.includes('Live notes'));
    assert.ok(!seen.includes('Secret draft') && !seen.includes('Needs review'), seen.join('|'));
    assert.ok(!(await titles()).includes('Secret draft'), 'anonymous visitors saw a private draft');
    assert.ok((await titles(adminToken)).includes('Secret draft'), 'admins must still see everything');

    const queue = (await send('GET', '/api/syllabus-management/content-approvals', null, adminToken)).json.list;
    const item = queue.find((a) => a.materialTitle === 'Needs review');
    assert.equal((await send('PUT', `/api/syllabus-management/content-approvals/${item._id}`, { status: 'Bogus' }, adminToken)).status, 400);
    await send('PUT', `/api/syllabus-management/content-approvals/${item._id}`, { status: 'Approved' }, adminToken);
    seen = await titles(studentToken);
    assert.ok(seen.includes('Needs review'), 'approved material stayed hidden');
    assert.equal((await EducationalMaterial.findOne({ materialTitle: 'Needs review' })).status, 'Approved');
  });
});

describe('notifications', () => {
  it('mark-read on an unknown id is a 404, not a 500', async () => {
    assert.equal((await send('PATCH', '/api/notifications/NTF999/read', null, studentToken)).status, 404);
  });
});

describe('demo data', () => {
  // Nothing is pre-populated any more: every admin row has to be created by an admin.
  it('is never created on read', async () => {
    const demoTitles = {
      subjects: (r) => r.subjectName,
      chapters: (r) => r.chapterName,
      'educational-materials': (r) => r.materialTitle,
      boards: (r) => r.boardName,
      'global-syllabus': (r) => r.name,
    };
    // Names that only ever came from the old demo seeds.
    const seeded = /^(Real Numbers|Polynomials|Light - Reflection|Chemical Reactions and Equations|English Literature|CBSE Master Syllabus|ICSE Comprehensive|State Board Core Curriculum|IB Diploma|Cambridge|UP Board|MP Board|Class 10 Real Numbers)/;

    for (const [path, nameOf] of Object.entries(demoTitles)) {
      const all = (await send('GET', `/api/syllabus-management/${path}`, null, adminToken)).json;
      const planted = all.map(nameOf).filter((n) => seeded.test(String(n)));
      assert.deepEqual(planted, [], `${path} returned demo rows nobody created`);
    }
  });

  it('a row an admin creates stays deleted', async () => {
    const created = (await send('POST', '/api/syllabus-management/boards', {
      boardName: 'Test Board', code: 'TB-1', boardType: 'National'
    }, adminToken)).json;
    assert.ok((await send('GET', '/api/syllabus-management/boards', null, adminToken))
      .json.some((r) => r.boardName === 'Test Board'));

    assert.equal((await send('DELETE', `/api/syllabus-management/boards/${created._id}`, null, adminToken)).status, 200);
    const again = (await send('GET', '/api/syllabus-management/boards', null, adminToken)).json;
    assert.ok(!again.some((r) => r.boardName === 'Test Board'), 'a deleted board came back');
  });
});

describe('analytics', () => {
  it('filters tolerate regex characters and count "Class 9" accounts', async () => {
    assert.equal((await send('GET', '/api/analytics?board=(', null, adminToken)).status, 200);
    assert.equal((await send('GET', '/api/analytics/educational-insights?board=(', null, adminToken)).status, 200);
    await User.create({ name: 'Nine', email: 'nine@example.com', password: 'secret123', classId: 'Class 9' });
    const data = (await send('GET', '/api/analytics', null, adminToken)).json;
    assert.ok(data.gradeData.find((g) => g.grade === 'Class 9').students >= 2, JSON.stringify(data.gradeData));
  });
});
