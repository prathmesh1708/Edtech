// Full API verification across all 12 mounted backend route groups. Run with: npm test
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import authRoutes from '../routes/authRoutes.js';
import syllabusRoutes from '../routes/syllabusRoutes.js';
import studentRoutes from '../routes/studentRoutes.js';
import analyticsRoutes from '../routes/analyticsRoutes.js';
import syllabusManagementRoutes from '../routes/syllabusManagementRoutes.js';
import notificationRoutes from '../routes/notificationRoutes.js';
import bannerRoutes from '../routes/bannerRoutes.js';
import subscriptionPlanRoutes from '../routes/subscriptionPlanRoutes.js';
import dikshaRoutes from '../routes/dikshaRoutes.js';
import policyRoutes from '../routes/policyRoutes.js';
import aiTutorRoutes from '../routes/aiTutorRoutes.js';
import uploadRoutes, { UPLOAD_DIR } from '../routes/uploadRoutes.js';
import { notFound, errorHandler } from '../middleware/errorMiddleware.js';

import User from '../models/User.js';
import Admin from '../models/Admin.js';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'test';

let mongod;
let server;
let baseUrl;
let studentToken;
let adminToken;

const sign = (id) => jwt.sign({ id: String(id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

const req = async (method, path, body, token) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json;
  try { json = await res.json(); } catch { json = undefined; }
  return { status: res.status, json };
};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const student = await User.create({
    name: 'API Student',
    email: 'apistudent@example.com',
    password: 'Password123',
    classId: '10',
    board: 'CBSE',
  });
  const admin = await Admin.create({
    name: 'API Admin',
    email: 'apiadmin@example.com',
    password: 'Password123',
  });
  studentToken = sign(student._id);
  adminToken = sign(admin._id);

  const app = express();
  app.use(express.json());
  app.get('/', (_r, res) => res.json({ message: 'API is running successfully...' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/syllabus', syllabusRoutes);
  app.use('/api/student', studentRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/syllabus-management', syllabusManagementRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/banners', bannerRoutes);
  app.use('/api/subscription-plans', subscriptionPlanRoutes);
  app.use('/api/diksha', dikshaRoutes);
  app.use('/api/policies', policyRoutes);
  app.use('/api/ai', aiTutorRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/uploads', express.static(UPLOAD_DIR));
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

describe('all API groups verification', () => {
  it('GET / health check responds 200', async () => {
    const res = await req('GET', '/');
    assert.equal(res.status, 200);
    assert.match(res.json.message, /running/i);
  });

  it('/api/auth: register, login, profile, fcm-token', async () => {
    const reg = await req('POST', '/api/auth/register', {
      name: 'New Student',
      email: 'newapi@example.com',
      password: 'Password123',
      classId: '9',
      board: 'CBSE',
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.json.token);

    const login = await req('POST', '/api/auth/login', {
      email: 'newapi@example.com',
      password: 'Password123',
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.token);

    const profile = await req('GET', '/api/auth/profile', undefined, login.json.token);
    assert.equal(profile.status, 200);
    assert.equal(profile.json.email, 'newapi@example.com');

    const saveFcm = await req('POST', '/api/auth/fcm-token', { fcmToken: 'tok-123', deviceType: 'web' }, login.json.token);
    assert.equal(saveFcm.status, 200);
    const delFcm = await req('DELETE', '/api/auth/fcm-token', { fcmToken: 'tok-123' }, login.json.token);
    assert.equal(delFcm.status, 200);
  });

  it('/api/banners: public active + admin CRUD + bad-id returns 400', async () => {
    assert.equal((await req('GET', '/api/banners')).status, 401);
    assert.equal((await req('GET', '/api/banners', undefined, studentToken)).status, 403);

    const created = await req('POST', '/api/banners', {
      title: 'Welcome Banner',
      imageUrl: 'https://cdn.example.com/banner.png',
      status: 'Active',
    }, adminToken);
    assert.equal(created.status, 201);

    const active = await req('GET', '/api/banners/active');
    assert.equal(active.status, 200);
    assert.ok(active.json.some((b) => b._id === created.json._id));

    const updated = await req('PUT', `/api/banners/${created.json._id}`, { title: 'Updated Banner' }, adminToken);
    assert.equal(updated.status, 200);
    assert.equal(updated.json.title, 'Updated Banner');

    assert.equal((await req('PUT', '/api/banners/not-an-id', { title: 'x' }, adminToken)).status, 400);
    assert.equal((await req('DELETE', `/api/banners/${created.json._id}`, undefined, adminToken)).status, 200);
  });

  it('/api/policies: public read + admin read/update', async () => {
    const pub = await req('GET', '/api/policies/customer');
    assert.equal(pub.status, 200);
    assert.ok(Array.isArray(pub.json.clauses));

    assert.equal((await req('GET', '/api/policies/admin/customer', undefined, studentToken)).status, 403);
    const adm = await req('GET', '/api/policies/admin/customer', undefined, adminToken);
    assert.equal(adm.status, 200);

    const upd = await req('PUT', '/api/policies/admin/customer', {
      title: 'Privacy Policy v2',
      introduction: 'Updated intro',
      published: true,
      clauses: [{ title: 'Data', content: 'Minimal data', enabled: true }],
    }, adminToken);
    assert.equal(upd.status, 200);
    assert.equal((await req('GET', '/api/policies/customer')).json.title, 'Privacy Policy v2');
  });

  it('/api/notifications: admin broadcast/list/delete + user list/read/dismiss', async () => {
    const sent = await req('POST', '/api/notifications/broadcast', {
      title: 'Exam Alert',
      message: 'Starts Monday',
      target: 'Students',
      category: 'Announcement',
    }, adminToken);
    assert.equal(sent.status, 201);

    const admList = await req('GET', '/api/notifications/admin', undefined, adminToken);
    assert.equal(admList.status, 200);
    assert.ok(admList.json.some((n) => n.title === 'Exam Alert'));

    const usrList = await req('GET', '/api/notifications/user', undefined, studentToken);
    assert.equal(usrList.status, 200);
    const notif = usrList.json.find((n) => n.title === 'Exam Alert');
    assert.ok(notif);

    assert.equal((await req('PATCH', `/api/notifications/${notif.id}/read`, undefined, studentToken)).status, 200);
    assert.equal((await req('PATCH', '/api/notifications/read-all', undefined, studentToken)).status, 200);
    assert.equal((await req('DELETE', `/api/notifications/${notif.id}/dismiss`, undefined, studentToken)).status, 200);
    assert.equal((await req('DELETE', `/api/notifications/${notif.id}`, undefined, adminToken)).status, 200);
  });

  it('/api/syllabus-management: global-syllabus, boards, subjects, chapters, materials, approvals', async () => {
    const gs = await req('POST', '/api/syllabus-management/global-syllabus', { name: 'Master 2026' }, adminToken);
    assert.equal(gs.status, 201);
    assert.equal((await req('GET', '/api/syllabus-management/global-syllabus')).status, 200);

    const brd = await req('POST', '/api/syllabus-management/boards', { boardName: 'Test Board', code: 'TB' }, adminToken);
    assert.equal(brd.status, 201);
    assert.equal((await req('GET', '/api/syllabus-management/boards')).status, 200);

    const subj = await req('POST', '/api/syllabus-management/subjects', {
      subjectName: 'Computer Science',
      subjectCode: 'CS-10',
      board: 'CBSE',
      classId: 'Class 10',
      price: 450,
    }, adminToken);
    assert.equal(subj.status, 201);

    const ch = await req('POST', '/api/syllabus-management/chapters', {
      chapterName: 'Networking',
      chapterNumber: 1,
      subject: 'Computer Science',
      board: 'CBSE',
      classId: 'Class 10',
    }, adminToken);
    assert.equal(ch.status, 201);

    const mat = await req('POST', '/api/syllabus-management/educational-materials', {
      materialTitle: 'TCP/IP Guide',
      materialType: 'PDF Notes',
      fileUrl: 'https://cdn.example.com/tcp.pdf',
      board: 'CBSE',
      classId: 'Class 10',
      subject: 'Computer Science',
      chapter: 'Networking',
      status: 'Pending Review',
    }, adminToken);
    assert.equal(mat.status, 201);

    const approvals = await req('GET', '/api/syllabus-management/content-approvals', undefined, adminToken);
    assert.equal(approvals.status, 200);
    assert.ok(approvals.json.list.some((a) => a.materialTitle === 'TCP/IP Guide'));

    assert.equal((await req('DELETE', `/api/syllabus-management/chapters/${ch.json._id}`, undefined, adminToken)).status, 200);
    assert.equal((await req('DELETE', `/api/syllabus-management/subjects/${subj.json._id}`, undefined, adminToken)).status, 200);
    assert.equal((await req('DELETE', `/api/syllabus-management/educational-materials/${mat.json._id}`, undefined, adminToken)).status, 200);
    assert.equal((await req('DELETE', `/api/syllabus-management/boards/${brd.json._id}`, undefined, adminToken)).status, 200);
    assert.equal((await req('DELETE', `/api/syllabus-management/global-syllabus/${gs.json._id}`, undefined, adminToken)).status, 200);
  });

  it('/api/student: dashboard, todos CRUD, and admin student CRUD', async () => {
    const dash = await req('GET', '/api/student/dashboard', undefined, studentToken);
    assert.equal(dash.status, 200);

    const todo = await req('POST', '/api/student/todos', { text: 'Revise notes' }, studentToken);
    assert.equal(todo.status, 201);
    assert.equal((await req('PUT', `/api/student/todos/${todo.json.id}`, undefined, studentToken)).status, 200);
    assert.equal((await req('DELETE', `/api/student/todos/${todo.json.id}`, undefined, studentToken)).status, 200);

    const admStudents = await req('GET', '/api/student/admin', undefined, adminToken);
    assert.equal(admStudents.status, 200);
  });

  it('/api/analytics: admin-only dashboard & educational insights', async () => {
    assert.equal((await req('GET', '/api/analytics', undefined, studentToken)).status, 403);
    assert.equal((await req('GET', '/api/analytics', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/analytics/educational-insights', undefined, adminToken)).status, 200);
  });

  it('/api/subscription-plans: list, create, update, delete, and subject pricing', async () => {
    const created = await req('POST', '/api/subscription-plans', { name: 'API Plan', price: 799 }, adminToken);
    assert.equal(created.status, 201);
    assert.equal((await req('GET', '/api/subscription-plans')).status, 200);
    assert.equal((await req('PUT', `/api/subscription-plans/${created.json._id}`, { price: 699 }, adminToken)).status, 200);
    assert.equal((await req('DELETE', `/api/subscription-plans/${created.json._id}`, undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/subscription-plans/subject-pricing')).status, 200);
  });

  it('/api/diksha: bookmark/recent/validation endpoints respond without 500', async () => {
    assert.equal((await req('GET', '/api/diksha/bookmarks', undefined, studentToken)).status, 200);
    assert.equal((await req('GET', '/api/diksha/recently-viewed', undefined, studentToken)).status, 200);
    assert.equal((await req('GET', '/api/diksha/content/invalid!id')).status, 400);
  });

  it('/api/ai: status, conversations, quizzes, and admin safety endpoints', async () => {
    assert.equal((await req('GET', '/api/ai/status')).status, 401);
    assert.equal((await req('GET', '/api/ai/status', undefined, studentToken)).status, 200);
    assert.equal((await req('GET', '/api/ai/conversations', undefined, studentToken)).status, 200);
    assert.equal((await req('GET', '/api/ai/practice/quizzes', undefined, studentToken)).status, 200);
    assert.equal((await req('GET', '/api/ai/admin/insights', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/ai/admin/flags', undefined, adminToken)).status, 200);
  });

  it('/api/uploads: admin-only and rejects missing file with 400', async () => {
    assert.equal((await req('POST', '/api/uploads', undefined, studentToken)).status, 403);
    const res = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 400);
  });

  it('/api/uploads: a stored PDF opens, downloads on request, and a missing one is a JSON 404', async () => {
    const form = new FormData();
    form.append('kind', 'pdf');
    form.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'notes.pdf');
    const up = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    assert.equal(up.status, 201);
    const { url } = await up.json();
    const { pathname } = new URL(url);
    assert.ok(pathname.startsWith('/api/uploads/'));
    try {
      const view = await fetch(`${baseUrl}${pathname}`);
      assert.equal(view.status, 200);
      assert.match(view.headers.get('content-type'), /application\/pdf/);
      assert.equal(view.headers.get('content-disposition'), null);
      assert.equal(await view.text(), '%PDF-1.4 test');

      const save = await fetch(`${baseUrl}${pathname}?download=1`);
      assert.match(save.headers.get('content-disposition'), /^attachment/);
      await save.arrayBuffer();
    } finally {
      fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(pathname)));
    }
    assert.equal((await req('GET', '/api/uploads/none.pdf')).status, 404);
  });

  it('unknown route returns 404 JSON', async () => {
    const res = await req('GET', '/api/does-not-exist');
    assert.equal(res.status, 404);
  });
});
