// Creates an admin account. The public sign-up form only makes student and parent
// accounts, so this is how the first admin (and every later one) is made.
//
//   npm run create-admin -- --email admin@school.in --name "Head Admin" [--phone 9876543210]
//
// The password comes from the ADMIN_PASSWORD environment variable, or is asked for
// without echo, so it never lands in shell history. To set a new password for an admin
// that already exists, add --reset.
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Admin from '../models/Admin.js';
import User from '../models/User.js';
import { exactText } from '../utils/regex.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Variables already set in the environment win over .env (dotenv never overrides them).
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1].trim() : undefined;
};

const fail = (message) => {
  console.error(`create-admin: ${message}`);
  process.exit(1);
};

const askHidden = (prompt) =>
  new Promise((resolve) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) fail('no terminal to ask for a password in. Set ADMIN_PASSWORD instead.');
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') {
          stdin.setRawMode(false);
          stdout.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    };
    stdin.on('data', onData);
  });

const email = option('email')?.toLowerCase();
const name = option('name') || 'Admin';
const phone = option('phone');
const reset = flag('reset');

if (!email) fail('give the admin\'s email: npm run create-admin -- --email admin@school.in --name "Head Admin"');
if (!process.env.MONGO_URI) fail('MONGO_URI is not set (edtech-backend/.env or the environment).');

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  password = await askHidden('Password for the admin (8+ characters): ');
  if (password !== (await askHidden('Repeat the password: '))) fail('the passwords do not match.');
}
if (password.length < 8) fail('use a password of at least 8 characters.');

await mongoose.connect(process.env.MONGO_URI);
const { host, port, name: db } = mongoose.connection;
console.log(`Connected to ${host}${port ? `:${port}` : ''}/${db}`);

try {
  if (await User.exists({ email: exactText(email) })) {
    fail(`${email} belongs to a student or parent account. Use a different email for the admin.`);
  }
  const existing = await Admin.findOne({ email: exactText(email) });
  if (existing && !reset) {
    fail(`an admin with ${email} already exists. Add --reset to give it a new password.`);
  }
  if (existing) {
    existing.password = password;
    if (option('name')) existing.name = name;
    if (phone) existing.phone = phone;
    await existing.save();
    console.log(`Set a new password for admin ${existing.email}.`);
  } else {
    const admin = await Admin.create({ name, email, password, phone });
    console.log(`Created admin ${admin.email} (${admin.name}). Sign in at /login/admin.`);
  }
} catch (error) {
  fail(error.message);
} finally {
  await mongoose.disconnect();
}
