// End-to-end admin -> user sync regression tests. Run with: npm test
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';

import studentRoutes from '../routes/studentRoutes.js';
import syllabusRoutes from '../routes/syllabusRoutes.js';
import syllabusManagementRoutes from '../routes/syllabusManagementRoutes.js';
import subscriptionPlanRoutes from '../routes/subscriptionPlanRoutes.js';
import { notFound, errorHandler } from '../middleware/errorMiddleware.js';
import User from '../models/User.js';
import Admin from '../models/Admin.js';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';
import Chapter from '../models/Chapter.js';
import EducationalMaterial from '../models/EducationalMaterial.js';
import SubscriptionPlan from '../models/SubscriptionPlan.js';
import Subscription from '../models/Subscription.js';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'test';

let mongod;
let server;
let baseUrl;
let studentToken;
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
  await (await import('mongoose')).default.connect(mongod.getUri());

  const student = await User.create({ name: 'Student', email: 'syncstudent@example.com', password: 'secret123', classId: '10', board: 'state-mp' });
  const admin = await Admin.create({ name: 'Admin', email: 'syncadmin@example.com', password: 'secret123' });
  studentToken = sign(student._id);
  adminToken = sign(admin._id);
  await Subscription.create({
    user: student._id,
    planName: 'Test All-Access',
    targetClass: 'All Classes',
    targetSubject: 'All Subjects',
    status: 'active',
    price: 0,
    startsAt: new Date(),
    expiresAt: new Date(Date.now() + 30 * 86400_000),
    paymentProvider: 'admin',
  });

  const app = express();
  app.use(express.json());
  app.use('/api/student', studentRoutes);
  app.use('/api/syllabus', syllabusRoutes);
  app.use('/api/syllabus-management', syllabusManagementRoutes);
  app.use('/api/subscription-plans', subscriptionPlanRoutes);
  app.use(notFound);
  app.use(errorHandler);

  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await (await import('mongoose')).default.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    Syllabus.deleteMany({}),
    Subject.deleteMany({}),
    Chapter.deleteMany({}),
    EducationalMaterial.deleteMany({}),
    SubscriptionPlan.deleteMany({}),
  ]);
});

describe('admin -> user course & content synchronization', () => {
  it('syncs Chapter Management CRUD to Syllabus, Student Dashboard, and ChapterView', async () => {
    const syl = await send('POST', '/api/syllabus', {
      board: 'cbse',
      class: '8',
      subjectName: 'History',
      chapters: [{ title: 'Chapter 1: How, When and Where', description: 'Intro' }],
    }, adminToken);
    assert.equal(syl.status, 201);

    const createdCh = await send('POST', '/api/syllabus-management/chapters', {
      chapterName: 'From Trade to Territory',
      chapterNumber: 2,
      subject: 'History',
      board: 'CBSE',
      classId: 'Class 8',
      description: 'East India Company',
      status: 'Active',
    }, adminToken);
    assert.equal(createdCh.status, 201);

    const detail = await send('GET', `/api/syllabus/${syl.json._id}`, null, studentToken);
    assert.equal(detail.status, 200);
    assert.ok(detail.json.chapters.some((c) => /From Trade to Territory/i.test(c.title)));

    // Updating the chapter updates what students see
    const updCh = await send('PUT', `/api/syllabus-management/chapters/${createdCh.json._id}`, {
      chapterName: 'From Trade to Empire',
    }, adminToken);
    assert.equal(updCh.status, 200);

    const detailAfter = await send('GET', `/api/syllabus/${syl.json._id}`, null, studentToken);
    assert.ok(detailAfter.json.chapters.some((c) => /From Trade to Empire/i.test(c.title)));
    assert.ok(!detailAfter.json.chapters.some((c) => /From Trade to Territory/i.test(c.title)));

    // Deactivating hides it from students
    await send('PUT', `/api/syllabus-management/chapters/${createdCh.json._id}`, { status: 'Inactive' }, adminToken);
    const detailInactive = await send('GET', `/api/syllabus/${syl.json._id}`, null, studentToken);
    assert.ok(!detailInactive.json.chapters.some((c) => /From Trade to Empire/i.test(c.title)));
    assert.equal((await send('GET', `/api/syllabus-management/chapters/${createdCh.json._id}`, null, studentToken)).status, 404);

    // Deleting removes it cleanly
    await send('PUT', `/api/syllabus-management/chapters/${createdCh.json._id}`, { status: 'Active' }, adminToken);
    await send('DELETE', `/api/syllabus-management/chapters/${createdCh.json._id}`, null, adminToken);
    const detailDeleted = await send('GET', `/api/syllabus/${syl.json._id}`, null, studentToken);
    assert.ok(!detailDeleted.json.chapters.some((c) => /From Trade to Empire/i.test(c.title)));
  });

  it('surfaces Subject Management edits, pricing, and unsynced subjects on student dashboard & syllabus', async () => {
    const preSeeded = await Subject.create({
      subjectName: 'Sanskrit',
      subjectCode: 'SAN-10',
      board: 'MP Board',
      classId: 'Class 10',
      price: 299,
      status: 'Active',
    });

    // Update price and description in Subject Management even though no Syllabus doc existed yet
    const upd = await send('PUT', `/api/syllabus-management/subjects/${preSeeded._id}`, {
      price: 349,
      description: 'Updated MPBSE Sanskrit',
    }, adminToken);
    assert.equal(upd.status, 200);

    const list = await send('GET', '/api/syllabus?board=state-mp&class=10');
    const sanskrit = list.json.find((s) => s.subjectName === 'Sanskrit');
    assert.ok(sanskrit, 'Subject missing from /api/syllabus');
    assert.equal(sanskrit.price, 349);

    const dash = await send('GET', '/api/student/dashboard?board=state-mp&class=10', null, studentToken);
    assert.ok(dash.json.subjects.some((s) => s.name === 'Sanskrit'), 'Subject missing from student dashboard');
  });

  it('attaches published EducationalMaterials to CourseDetail/SubjectDetail and ChapterView across board spellings', async () => {
    const syl = await send('POST', '/api/syllabus', {
      board: 'mp',
      class: '10',
      subjectName: 'Physics',
      chapters: [{ title: 'Chapter 1: Optics', description: 'Light & Lenses' }],
    }, adminToken);
    const chapterId = syl.json.chapters[0]._id;

    await send('POST', '/api/syllabus-management/educational-materials', {
      materialTitle: 'Optics Formula Sheet',
      materialType: 'PDF Notes',
      fileUrl: 'https://cdn.example.com/optics.pdf',
      board: 'MP Board',
      classId: 'Class 10',
      subject: 'Physics',
      chapter: 'Chapter 1: Optics',
      status: 'Published',
      visibility: 'Public',
    }, adminToken);

    const course = await send('GET', `/api/syllabus/${syl.json._id}`, null, studentToken);
    assert.equal(course.status, 200);
    assert.ok(course.json.materials.some((m) => m.title === 'Optics Formula Sheet'));

    const chapter = await send('GET', `/api/syllabus-management/chapters/${chapterId}`, null, studentToken);
    assert.equal(chapter.status, 200);
    assert.ok(chapter.json.resources.some((r) => r.title === 'Optics Formula Sheet'));
  });

  it('persists admin SubscriptionPlan CRUD and pricing rules to the API', async () => {
    const created = await send('POST', '/api/subscription-plans', {
      name: 'Board Topper Pass',
      targetClass: 'Class 10',
      targetSubject: 'All Subjects',
      price: 1999,
      duration: 'Quarterly',
      features: 'Notes, Videos',
      status: 'Active',
    }, adminToken);
    assert.equal(created.status, 201);

    const updated = await send('PUT', `/api/subscription-plans/${created.json._id}`, {
      price: 1799,
    }, adminToken);
    assert.equal(updated.status, 200);
    assert.equal(updated.json.price, 1799);

    const list = await send('GET', '/api/subscription-plans');
    assert.ok(list.json.some((p) => p.name === 'Board Topper Pass' && p.price === 1799));

    const pricing = await send('POST', '/api/subscription-plans/subject-pricing', {
      perSubjectMonthly: 550,
      quarterlyDiscount: 15,
      yearlyDiscount: 25,
    }, adminToken);
    assert.equal(pricing.status, 200);
    const fetchedPricing = await send('GET', '/api/subscription-plans/subject-pricing');
    assert.equal(fetchedPricing.json.perSubjectMonthly, 550);
    assert.equal(fetchedPricing.json.quarterlyDiscount, 15);
  });
});
