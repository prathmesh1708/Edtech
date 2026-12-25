// Run with: node --test tests/uploadGuard.test.js
// A file uploaded to a developer's computer never reaches the live server, so its link
// must not get into the online database. The live site itself must never be refused.
import { it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'node:child_process';
import mongoose from 'mongoose';
import { refuseUnreachableUpload } from '../middleware/uploadGuard.js';

const ATLAS = 'cluster0-shard-00-00.example.mongodb.net';
const LOCAL_APP = 'http://localhost:5173';

/** Runs the guard and returns the refusal status, or 'allowed'. */
const attempt = ({ origin, hostname, dbHost }) => {
  Object.defineProperty(mongoose.connection, 'host', { value: dbHost, configurable: true });
  let result;
  const req = { hostname, get: (name) => (name === 'origin' ? origin : undefined) };
  const res = { status: (code) => ({ json: (body) => { result = { code, body }; } }) };
  refuseUnreachableUpload(req, res, () => { result = 'allowed'; });
  return result;
};

afterEach(() => {
  delete mongoose.connection.host;
  delete process.env.ALLOW_LOCAL_UPLOADS;
});

it('refuses a local upload when the database is online, and says what to do', () => {
  const { code, body } = attempt({ origin: LOCAL_APP, hostname: 'localhost', dbHost: ATLAS });
  assert.equal(code, 409);
  assert.match(body.message, /live site's admin panel/);
});

it('allows the live site, even behind a proxy that passes Host on as 127.0.0.1', () => {
  for (const hostname of ['studywisely.in', '127.0.0.1']) {
    assert.equal(attempt({ origin: 'https://studywisely.in', hostname, dbHost: ATLAS }), 'allowed');
  }
});

it('allows a local app talking to the live API, and a request with no Origin', () => {
  assert.equal(attempt({ origin: LOCAL_APP, hostname: 'studywisely.in', dbHost: ATLAS }), 'allowed');
  assert.equal(attempt({ origin: undefined, hostname: '127.0.0.1', dbHost: ATLAS }), 'allowed');
});

it('allows a local upload with a local database, or when explicitly enabled', () => {
  assert.equal(attempt({ origin: LOCAL_APP, hostname: 'localhost', dbHost: '127.0.0.1' }), 'allowed');
  process.env.ALLOW_LOCAL_UPLOADS = 'true';
  assert.equal(attempt({ origin: LOCAL_APP, hostname: 'localhost', dbHost: ATLAS }), 'allowed');
});

it('stores uploads in the backend folder whatever folder Node starts in', () => {
  const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const script = `import(${JSON.stringify(new URL('../routes/uploadRoutes.js', import.meta.url).href)})
    .then((m) => { process.stdout.write(m.UPLOAD_DIR); process.exit(0); })`;
  const out = execFileSync(process.execPath, ['-e', script], { cwd: path.dirname(backend), encoding: 'utf8' });
  assert.equal(out, path.join(backend, 'uploads'));
});
