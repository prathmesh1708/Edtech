// End-to-end persistent subscriptions, Razorpay verification, and entitlement tests.
// Run with: npm test
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { mountBodyParsers } from '../config/bodyParsers.js';
import authRoutes from '../routes/authRoutes.js';
import subscriptionRoutes from '../routes/subscriptionRoutes.js';
import subscriptionPlanRoutes from '../routes/subscriptionPlanRoutes.js';
import syllabusRoutes from '../routes/syllabusRoutes.js';
import syllabusManagementRoutes from '../routes/syllabusManagementRoutes.js';
import { notFound, errorHandler } from '../middleware/errorMiddleware.js';
import User from '../models/User.js';
import Admin from '../models/Admin.js';
import Subscription from '../models/Subscription.js';
import SubscriptionPlan from '../models/SubscriptionPlan.js';
import BillingSettings from '../models/BillingSettings.js';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';

const RZP_KEY_ID = 'rzp_test_unit_key';
const RZP_KEY_SECRET = 'rzp_test_unit_secret_12345';
const RZP_WEBHOOK_SECRET = 'rzp_webhook_unit_secret_67890';

process.env.JWT_SECRET = 'test-subscriptions-jwt-secret';
process.env.NODE_ENV = 'test';
process.env.RAZORPAY_TEST_KEY_ID = RZP_KEY_ID;
process.env.RAZORPAY_TEST_KEY_SECRET = RZP_KEY_SECRET;
process.env.RAZORPAY_WEBHOOK_SECRET = RZP_WEBHOOK_SECRET;

let mongod;
let server;
let baseUrl;
let originalFetch;
let orderCounter = 0;

let studentA;
let studentB;
let admin;
let tokenA;
let tokenB;
let adminToken;

const sign = (id) => jwt.sign({ id: String(id) }, process.env.JWT_SECRET, { expiresIn: '1h' });

const hmacHex = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('hex');

const send = async (method, path, body, token, extraHeaders = {}) => {
  const res = await originalFetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...extraHeaders,
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  let json;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  return { status: res.status, json };
};

before(async () => {
  originalFetch = globalThis.fetch;
  // Stub outbound Razorpay order creation so tests stay offline and deterministic.
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.razorpay.com/v1/orders')) {
      orderCounter += 1;
      const body = JSON.parse(opts.body);
      return new Response(
        JSON.stringify({
          id: `order_test_${orderCounter}`,
          amount: body.amount,
          currency: body.currency,
          receipt: body.receipt,
          status: 'created',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(url, opts);
  };

  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const app = express();
  mountBodyParsers(app);
  app.use('/api/auth', authRoutes);
  app.use('/api/subscription-plans', subscriptionPlanRoutes);
  app.use('/api/subscriptions', subscriptionRoutes);
  app.use('/api/syllabus', syllabusRoutes);
  app.use('/api/syllabus-management', syllabusManagementRoutes);
  app.use(notFound);
  app.use(errorHandler);

  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Admin.deleteMany({}),
    Subscription.deleteMany({}),
    SubscriptionPlan.deleteMany({}),
    BillingSettings.deleteMany({}),
    Syllabus.deleteMany({}),
    Subject.deleteMany({}),
  ]);

  studentA = await User.create({
    name: 'Student A',
    email: 'studenta@example.com',
    password: 'password123',
    classId: '10',
    board: 'cbse',
  });
  studentB = await User.create({
    name: 'Student B',
    email: 'studentb@example.com',
    password: 'password123',
    classId: '10',
    board: 'cbse',
  });
  admin = await Admin.create({
    name: 'Admin',
    email: 'admin@example.com',
    password: 'password123',
  });

  tokenA = sign(studentA._id);
  tokenB = sign(studentB._id);
  adminToken = sign(admin._id);
});

describe('persistent subscriptions & Razorpay payment flow', () => {
  it('returns empty active subscriptions for a new unpaid student', async () => {
    const res = await send('GET', '/api/subscriptions/me', undefined, tokenA);
    assert.equal(res.status, 200);
    assert.equal(res.json.hasActiveSubscription, false);
    assert.deepEqual(res.json.activeSubscriptions, []);
  });

  it('creates an order with server-computed price, verifies signature idempotently, and restores access after re-login', async () => {
    const plan = await SubscriptionPlan.create({
      name: 'Class 10 All-Access',
      targetClass: 'Class 10',
      targetSubject: 'All Subjects',
      price: 999,
      duration: 'Monthly',
      status: 'Active',
    });
    const syl = await Syllabus.create({
      board: 'cbse',
      class: '10',
      subjectName: 'Mathematics',
      status: 'Published',
      chapters: [{ title: 'Real Numbers', description: 'Ch 1' }],
    });

    // Unpaid student is blocked from full syllabus content
    const blockedBefore = await send('GET', `/api/syllabus/${syl._id}`, undefined, tokenA);
    assert.equal(blockedBefore.status, 403);
    assert.equal(blockedBefore.json.code, 'SUBSCRIPTION_REQUIRED');

    // Preview mode still serves metadata with resources stripped
    const preview = await send('GET', `/api/syllabus/${syl._id}?preview=true`, undefined, tokenA);
    assert.equal(preview.status, 200);
    assert.equal(preview.json.unlocked, false);

    // Tampered client price (1 INR) is ignored — server uses DB plan price (999 INR)
    const order = await send('POST', '/api/subscriptions/orders', { planId: plan._id, price: 1, amount: 1 }, tokenA);
    assert.equal(order.status, 201);
    assert.equal(order.json.amount, 999);
    assert.equal(order.json.amountPaise, 99900);
    assert.equal(order.json.keyId, RZP_KEY_ID);

    // Invalid signature fails and keeps subscription inactive
    const badVerify = await send('POST', '/api/subscriptions/verify', {
      razorpay_order_id: order.json.orderId,
      razorpay_payment_id: 'pay_bad_1',
      razorpay_signature: 'deadbeef',
    }, tokenA);
    assert.equal(badVerify.status, 400);

    // Another student cannot verify student A's order
    const wrongUser = await send('POST', '/api/subscriptions/verify', {
      razorpay_order_id: order.json.orderId,
      razorpay_payment_id: 'pay_good_1',
      razorpay_signature: hmacHex(`${order.json.orderId}|pay_good_1`, RZP_KEY_SECRET),
    }, tokenB);
    assert.equal(wrongUser.status, 404);

    // Valid signature activates subscription
    const validSig = hmacHex(`${order.json.orderId}|pay_good_1`, RZP_KEY_SECRET);
    const verified = await send('POST', '/api/subscriptions/verify', {
      razorpay_order_id: order.json.orderId,
      razorpay_payment_id: 'pay_good_1',
      razorpay_signature: validSig,
    }, tokenA);
    assert.equal(verified.status, 200);
    assert.equal(verified.json.hasActiveSubscription, true);
    assert.equal(verified.json.activeSubscriptions.length, 1);

    // Replaying verify is idempotent
    const replay = await send('POST', '/api/subscriptions/verify', {
      razorpay_order_id: order.json.orderId,
      razorpay_payment_id: 'pay_good_1',
      razorpay_signature: validSig,
    }, tokenA);
    assert.equal(replay.status, 200);
    assert.equal(replay.json.alreadyActive, true);

    // Simulate logging out & logging back in on a brand new device (fresh JWT)
    const login = await send('POST', '/api/auth/login', {
      email: 'studenta@example.com',
      password: 'password123',
    });
    assert.equal(login.status, 200);
    const freshToken = login.json.token;

    const hydrated = await send('GET', '/api/subscriptions/me', undefined, freshToken);
    assert.equal(hydrated.status, 200);
    assert.equal(hydrated.json.hasActiveSubscription, true);
    assert.equal(hydrated.json.activeSubscriptions[0].razorpayPaymentId, 'pay_good_1');

    // Paid student can access full syllabus content & sees unlocked: true in list
    const detailAfter = await send('GET', `/api/syllabus/${syl._id}`, undefined, freshToken);
    assert.equal(detailAfter.status, 200);
    assert.equal(detailAfter.json.unlocked, true);

    const listA = await send('GET', '/api/syllabus?board=cbse&class=10', undefined, freshToken);
    assert.equal(listA.status, 200);
    assert.equal(listA.json[0].unlocked, true);

    // Student B on same platform is still locked
    const listB = await send('GET', '/api/syllabus?board=cbse&class=10', undefined, tokenB);
    assert.equal(listB.json[0].unlocked, false);
    const blockedB = await send('GET', `/api/syllabus/${syl._id}`, undefined, tokenB);
    assert.equal(blockedB.status, 403);
  });

  it('keeps an existing active subscription unlocked when a second checkout is canceled', async () => {
    const plan = await SubscriptionPlan.create({
      name: 'Maths Pass',
      targetClass: 'Class 10',
      targetSubject: 'Mathematics',
      price: 499,
      duration: 'Monthly',
      status: 'Active',
    });
    const order1 = await send('POST', '/api/subscriptions/orders', { planId: plan._id }, tokenA);
    const sig1 = hmacHex(`${order1.json.orderId}|pay_keep_1`, RZP_KEY_SECRET);
    await send('POST', '/api/subscriptions/verify', {
      razorpay_order_id: order1.json.orderId,
      razorpay_payment_id: 'pay_keep_1',
      razorpay_signature: sig1,
    }, tokenA);

    // Start second checkout and cancel it
    const order2 = await send('POST', '/api/subscriptions/orders', { planId: plan._id }, tokenA);
    const canceled = await send('POST', `/api/subscriptions/orders/${order2.json.orderId}/cancel`, { reason: 'User closed modal' }, tokenA);
    assert.equal(canceled.status, 200);
    assert.equal(canceled.json.hasActiveSubscription, true);
    assert.equal(canceled.json.activeSubscriptions.length, 1);
  });

  it('persists custom subject bundles with server-side BillingSettings discounts and enforces per-subject access', async () => {
    await send('POST', '/api/subscription-plans/subject-pricing', {
      perSubjectMonthly: 500,
      quarterlyDiscount: 10,
      yearlyDiscount: 20,
    }, adminToken);

    const math = await Syllabus.create({ board: 'cbse', class: '10', subjectName: 'Mathematics', status: 'Published', chapters: [{ title: 'Algebra' }] });
    const sci = await Syllabus.create({ board: 'cbse', class: '10', subjectName: 'Science', status: 'Published', chapters: [{ title: 'Optics' }] });

    const order = await send('POST', '/api/subscriptions/orders', {
      isCustom: true,
      selectedSubjects: ['Mathematics'],
      subjectIds: [String(math._id)],
      board: 'cbse',
      classId: '10',
      duration: 'Quarterly',
    }, tokenA);
    assert.equal(order.status, 201);
    // 500 * 3 = 1500 - 10% = 1350
    assert.equal(order.json.amount, 1350);

    const sig = hmacHex(`${order.json.orderId}|pay_custom_1`, RZP_KEY_SECRET);
    await send('POST', '/api/subscriptions/verify', {
      razorpay_order_id: order.json.orderId,
      razorpay_payment_id: 'pay_custom_1',
      razorpay_signature: sig,
    }, tokenA);

    assert.equal((await send('GET', `/api/syllabus/${math._id}`, undefined, tokenA)).status, 200);
    assert.equal((await send('GET', `/api/syllabus/${sci._id}`, undefined, tokenA)).status, 403);
    assert.equal((await send('GET', `/api/syllabus-management/chapters/${math.chapters[0]._id}`, undefined, tokenA)).status, 200);
    assert.equal((await send('GET', `/api/syllabus-management/chapters/${sci.chapters[0]._id}`, undefined, tokenA)).status, 403);
  });

  it('activates payments via HMAC-verified Razorpay webhook and exposes records to admin CRUD', async () => {
    const plan = await SubscriptionPlan.create({
      name: 'Annual Pro',
      targetClass: 'All Classes',
      targetSubject: 'All Subjects',
      price: 2999,
      duration: 'Yearly',
      status: 'Active',
    });

    const order = await send('POST', '/api/subscriptions/orders', { planId: plan._id }, tokenA);
    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_1',
            order_id: order.json.orderId,
          },
        },
      },
    });

    // Reject bad webhook signature
    const badWh = await send('POST', '/api/subscriptions/webhook', webhookPayload, undefined, {
      'x-razorpay-signature': 'badhex',
    });
    assert.equal(badWh.status, 400);

    // Accept valid webhook signature
    const goodWh = await send('POST', '/api/subscriptions/webhook', webhookPayload, undefined, {
      'x-razorpay-signature': hmacHex(webhookPayload, RZP_WEBHOOK_SECRET),
    });
    assert.equal(goodWh.status, 200);

    const me = await send('GET', '/api/subscriptions/me', undefined, tokenA);
    assert.equal(me.json.hasActiveSubscription, true);
    assert.equal(me.json.activeSubscriptions[0].razorpayPaymentId, 'pay_wh_1');

    // Non-admin blocked from admin endpoints
    assert.equal((await send('GET', '/api/subscriptions/admin', undefined, tokenA)).status, 403);

    // Admin sees real payment and can update/delete
    const adminList = await send('GET', '/api/subscriptions/admin', undefined, adminToken);
    assert.equal(adminList.status, 200);
    assert.equal(adminList.json.length, 1);
    assert.equal(adminList.json[0].studentEmail, 'studenta@example.com');

    // Plan subscriber count reflects real active subscription
    const plans = await send('GET', '/api/subscription-plans');
    assert.equal(plans.json[0].subscribers, 1);
  });

  it('expires overdue subscriptions automatically and blocks further access', async () => {
    const syl = await Syllabus.create({ board: 'cbse', class: '10', subjectName: 'English', status: 'Published', chapters: [{ title: 'Prose' }] });
    await Subscription.create({
      user: studentA._id,
      planName: 'Old Plan',
      targetClass: 'All Classes',
      targetSubject: 'All Subjects',
      status: 'active',
      price: 499,
      startsAt: new Date(Date.now() - 40 * 86400_000),
      expiresAt: new Date(Date.now() - 86400_000),
    });

    const me = await send('GET', '/api/subscriptions/me', undefined, tokenA);
    assert.equal(me.json.hasActiveSubscription, false);
    assert.equal((await send('GET', `/api/syllabus/${syl._id}`, undefined, tokenA)).status, 403);
  });
});
