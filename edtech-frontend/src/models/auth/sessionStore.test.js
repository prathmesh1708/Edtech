import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PORTALS,
  portalForPath,
  portalForRole,
  readSession,
  writeSession,
  clearSession,
  readToken,
  migrateLegacySession,
} from './sessionStore.js';

// Minimal stand-in for the browser's localStorage. The store reads
// globalThis.localStorage on every call, so installing this is enough.
class FakeStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

const withStorage = (initial, fn) => {
  const previous = globalThis.localStorage;
  const storage = new FakeStorage(initial);
  globalThis.localStorage = storage;
  try {
    return fn(storage);
  } finally {
    globalThis.localStorage = previous;
  }
};

const ADMIN = { _id: 'a1', name: 'Master Admin', role: 'admin' };
const STUDENT = { _id: 's1', name: 'Ananya R.', role: 'student', classId: '12', board: 'CBSE' };

test('portalForPath routes every admin path to the admin portal', () => {
  for (const path of ['/admin', '/admin/', '/admin/students', '/admin/syllabus/global', '/login/admin', '/admin/login']) {
    assert.equal(portalForPath(path), PORTALS.ADMIN, path);
  }
});

test('portalForPath routes student and public paths to the student portal', () => {
  for (const path of ['/', '/login', '/student', '/student/dashboard', '/student/dashboard/notes', '/courses', '/register']) {
    assert.equal(portalForPath(path), PORTALS.STUDENT, path);
  }
});

test('portalForPath does not treat an /administration-style path as the admin portal', () => {
  assert.equal(portalForPath('/administrators'), PORTALS.STUDENT);
});

test('portalForPath tolerates a missing or non-string path', () => {
  assert.equal(portalForPath(undefined), PORTALS.STUDENT);
  assert.equal(portalForPath(null), PORTALS.STUDENT);
});

test('portalForRole keys the session by who signed in, not where they signed in', () => {
  assert.equal(portalForRole('admin'), PORTALS.ADMIN);
  assert.equal(portalForRole('Admin'), PORTALS.ADMIN);
  assert.equal(portalForRole('student'), PORTALS.STUDENT);
  assert.equal(portalForRole(undefined), PORTALS.STUDENT);
});

// The bug this module exists to prevent: both portals share one origin, so a
// single pair of keys meant the newest login overwrote whoever was signed in.
test('an admin signing in does not convert a signed-in student into an admin', () => {
  withStorage({}, () => {
    writeSession(PORTALS.STUDENT, STUDENT, 'student-jwt');
    writeSession(PORTALS.ADMIN, ADMIN, 'admin-jwt');

    const student = readSession(PORTALS.STUDENT);
    assert.equal(student.token, 'student-jwt');
    assert.equal(student.user.role, 'student');
    assert.equal(student.user.name, 'Ananya R.');

    const admin = readSession(PORTALS.ADMIN);
    assert.equal(admin.token, 'admin-jwt');
    assert.equal(admin.user.role, 'admin');
  });
});

test('each portal path reads its own session while both are signed in', () => {
  withStorage({}, () => {
    writeSession(PORTALS.STUDENT, STUDENT, 'student-jwt');
    writeSession(PORTALS.ADMIN, ADMIN, 'admin-jwt');

    assert.equal(readToken(portalForPath('/student/dashboard')), 'student-jwt');
    assert.equal(readToken(portalForPath('/admin/students')), 'admin-jwt');
  });
});

test('signing out of one portal leaves the other signed in', () => {
  withStorage({}, () => {
    writeSession(PORTALS.STUDENT, STUDENT, 'student-jwt');
    writeSession(PORTALS.ADMIN, ADMIN, 'admin-jwt');

    clearSession(PORTALS.ADMIN);

    assert.deepEqual(readSession(PORTALS.ADMIN), { token: null, user: null });
    assert.equal(readSession(PORTALS.STUDENT).token, 'student-jwt');
  });
});

test('readSession returns an empty session when nothing is stored', () => {
  withStorage({}, () => {
    assert.deepEqual(readSession(PORTALS.STUDENT), { token: null, user: null });
    assert.equal(readToken(PORTALS.ADMIN), null);
  });
});

test('readSession discards a corrupt user blob instead of throwing', () => {
  withStorage({ sw_student_token: 'student-jwt', sw_student_user: 'not json' }, () => {
    assert.deepEqual(readSession(PORTALS.STUDENT), { token: null, user: null });
  });
});

test('readSession treats a token without a user as no session', () => {
  withStorage({ sw_student_token: 'student-jwt' }, () => {
    assert.deepEqual(readSession(PORTALS.STUDENT), { token: null, user: null });
  });
});

test('a legacy admin session is migrated into the admin slot', () => {
  withStorage({ sw_token: 'old-jwt', sw_user: JSON.stringify(ADMIN) }, (storage) => {
    assert.equal(migrateLegacySession(), PORTALS.ADMIN);

    assert.equal(readSession(PORTALS.ADMIN).token, 'old-jwt');
    assert.deepEqual(readSession(PORTALS.STUDENT), { token: null, user: null });
    assert.equal(storage.getItem('sw_token'), null);
    assert.equal(storage.getItem('sw_user'), null);
  });
});

test('a legacy student session is migrated into the student slot', () => {
  withStorage({ sw_token: 'old-jwt', sw_user: JSON.stringify(STUDENT) }, () => {
    assert.equal(migrateLegacySession(), PORTALS.STUDENT);
    assert.equal(readSession(PORTALS.STUDENT).token, 'old-jwt');
    assert.deepEqual(readSession(PORTALS.ADMIN), { token: null, user: null });
  });
});

test('migration never overwrites a session already held in the target slot', () => {
  withStorage({ sw_token: 'old-jwt', sw_user: JSON.stringify(ADMIN) }, (storage) => {
    writeSession(PORTALS.ADMIN, { ...ADMIN, name: 'Current Admin' }, 'current-jwt');

    migrateLegacySession();

    assert.equal(readSession(PORTALS.ADMIN).token, 'current-jwt');
    assert.equal(storage.getItem('sw_token'), null, 'legacy keys are still cleared');
  });
});

test('migration is a no-op when there is no legacy session', () => {
  withStorage({}, () => {
    assert.equal(migrateLegacySession(), null);
    assert.deepEqual(readSession(PORTALS.STUDENT), { token: null, user: null });
  });
});

test('migration clears a corrupt legacy session rather than leaving it behind', () => {
  withStorage({ sw_token: 'old-jwt', sw_user: 'not json' }, (storage) => {
    assert.equal(migrateLegacySession(), null);
    assert.equal(storage.getItem('sw_token'), null);
    assert.equal(storage.getItem('sw_user'), null);
  });
});

test('the store is inert when no storage is available', () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = undefined;
  try {
    assert.deepEqual(readSession(PORTALS.STUDENT), { token: null, user: null });
    assert.doesNotThrow(() => writeSession(PORTALS.STUDENT, STUDENT, 'student-jwt'));
    assert.doesNotThrow(() => clearSession(PORTALS.STUDENT));
    assert.equal(migrateLegacySession(), null);
  } finally {
    globalThis.localStorage = previous;
  }
});
