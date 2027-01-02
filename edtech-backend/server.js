import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import connectDB from './config/db.js';
import { mountBodyParsers } from './config/bodyParsers.js';
import authRoutes from './routes/authRoutes.js';
import syllabusRoutes from './routes/syllabusRoutes.js';
import syllabusImportRoutes from './routes/syllabusImportRoutes.js';
import studentRoutes from './routes/studentRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import syllabusManagementRoutes from './routes/syllabusManagementRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import bannerRoutes from './routes/bannerRoutes.js';
import subscriptionPlanRoutes from './routes/subscriptionPlanRoutes.js';
import subscriptionRoutes from './routes/subscriptionRoutes.js';
import dikshaRoutes from './routes/dikshaRoutes.js';
import policyRoutes from './routes/policyRoutes.js';
import aiTutorRoutes from './routes/aiTutorRoutes.js';
import uploadRoutes, { serveUploads, fallbackToLiveUploads } from './routes/uploadRoutes.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';

// Load environment variables
dotenv.config();

// Connect to MongoDB. Awaited before the server listens (see app.listen below), so a
// request arriving at boot is never queued in mongoose's operation buffer waiting for it.
const dbReady = connectDB();

const app = express();

// Behind nginx / a load balancer, set TRUST_PROXY=1 so req.ip (used by the rate limiters)
// is the real client address. Leave unset when Node faces the internet directly, otherwise
// clients could fake their IP with an X-Forwarded-For header.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

// Standard middleware
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'https://studywisely.in',
  'https://www.studywisely.in',
  'http://studywisely.in',
  'http://www.studywisely.in',
  'https://edtech-frontend-lovat.vercel.app',
  process.env.CLIENT_URL,
  process.env.FRONTEND_URL
].filter(Boolean);

if (process.env.FRONTEND_URL) {
  allowedOrigins.push(...process.env.FRONTEND_URL.split(',').map(url => url.trim()));
}

const corsOptions = {
  // Only our own sites may call the API from a browser. Requests without an Origin header
  // (mobile apps, server-to-server, curl) are not browser cross-site calls and are allowed.
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const clean = origin.replace(/\/+$/, '');
    // Any port on the dev machine: vite picks a new one whenever 5173 is taken.
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(clean)) return callback(null, true);
    callback(null, allowedOrigins.includes(clean));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  exposedHeaders: ['Set-Cookie'],
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));
// Body parsing, including the two routes whose payloads exceed the 100 KB default
// (see config/bodyParsers.js). Kept there so its tests run the real configuration.
mountBodyParsers(app);

// Main server status route
app.get('/', (req, res) => {
  res.json({ message: 'API is running successfully...' });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/syllabus', syllabusRoutes);
app.use('/api/syllabus-import', syllabusImportRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/syllabus-management', syllabusManagementRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/banners', bannerRoutes);
app.use('/api/subscription-plans', subscriptionPlanRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/diksha', dikshaRoutes);
app.use('/api/policies', policyRoutes);
app.use('/api/ai', aiTutorRoutes);
app.use('/api/uploads', uploadRoutes);

// Uploaded study material is served at /api/uploads/<name> by uploadRoutes. This older
// path stays for links saved before that, and works only where /uploads reaches Node.
app.use('/uploads', serveUploads, fallbackToLiveUploads);

// Error Handling middleware
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5001;

// Optional integrations are configured purely through .env, which is git-ignored and
// therefore absent on a fresh deploy. scripts/check-env.js covers `npm start`/`npm run dev`,
// but production runs `node server.js` directly (pm2), so that check never fires there and a
// missing key shows up only as a 503 on one page. Report the state at boot, on every launch path.
const reportIntegrations = () => {
  const isHttps = (value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  };

  const off = [];
  const dikshaBase = (process.env.DIKSHA_API_BASE_URL || '').trim();
  if (!dikshaBase) {
    off.push('DIKSHA library OFF: DIKSHA_API_BASE_URL is not set (set it to https://diksha.gov.in)');
  } else if (!isHttps(dikshaBase)) {
    off.push(`DIKSHA library OFF: DIKSHA_API_BASE_URL is not a valid https URL (got "${dikshaBase}")`);
  }
  if (!(process.env.GEMINI_API_KEY || '').trim()) {
    off.push('AI tutor OFF: GEMINI_API_KEY is not set');
  }
  const rzpKey = (process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_TEST_KEY_ID || '').trim();
  const rzpSecret = (process.env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_TEST_KEY_SECRET || '').trim();
  if (!rzpKey || !rzpSecret) {
    off.push('Razorpay payments OFF: RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (or RAZORPAY_TEST_*) not set');
  }

  if (off.length) {
    console.warn(
      ['', '--- Optional integrations not configured ---', ...off.map((line) => `  ${line}`), '']
        .join('\n')
    );
  }
};

dbReady.finally(() => {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    reportIntegrations();
  });
});
