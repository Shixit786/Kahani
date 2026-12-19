import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  requireAuth,
  requireRole,
  deriveActor,
  getJwtSecret,
} from '../src/lib/auth.js';
import { toPublicUser } from '../src/models/User.js';

const USER = {
  id: '507f1f77bcf86cd799439011',
  name: 'Insp. Verma',
  email: 'officer@kahani.local',
  role: 'investigating_officer',
  badgeOrOrg: 'Cyber Cell',
};

test('password hashing uses unique random salts and verifies accurately', () => {
  const h1 = hashPassword('StrongPass@123');
  const h2 = hashPassword('StrongPass@123');
  assert.notEqual(h1, h2);
  assert.equal(verifyPassword('StrongPass@123', h1), true);
  assert.equal(verifyPassword('WrongPass', h1), false);
  assert.equal(verifyPassword('StrongPass@123', 'malformed'), false);
});

test('JWT signs, verifies, rejects tampering, and rejects expiration', () => {
  const secret = 'test-secret-with-enough-length';
  const token = signToken(USER, { secret, expiresInSeconds: 60 });
  const decoded = verifyToken(token, { secret });
  assert.equal(decoded.sub, USER.id);
  assert.equal(decoded.role, USER.role);

  const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
  assert.throws(() => verifyToken(tampered, { secret }));

  const expired = signToken(USER, { secret, expiresInSeconds: -5 });
  assert.throws(() => verifyToken(expired, { secret }));
});

test('getJwtSecret throws loudly in production when JWT_SECRET is missing', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    assert.throws(() => getJwtSecret());
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSecret !== undefined) process.env.JWT_SECRET = prevSecret;
  }
});

test('requireAuth and requireRole enforce 401/403 correctly', () => {
  let status = null;
  let nextCalled = false;
  const makeRes = () => ({ status(s) { status = s; return this; }, json() { return this; } });

  requireAuth({ headers: {} }, makeRes(), () => { nextCalled = true; });
  assert.equal(status, 401);
  assert.equal(nextCalled, false);

  const token = signToken(USER, { expiresInSeconds: 60 });
  const req = { headers: { authorization: `Bearer ${token}` } };
  status = null;
  requireAuth(req, makeRes(), () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(req.user.email, USER.email);

  status = null;
  nextCalled = false;
  requireRole('investigating_officer')({ user: { role: 'viewer' } }, makeRes(), () => { nextCalled = true; });
  assert.equal(status, 403);
  assert.equal(nextCalled, false);

  nextCalled = false;
  requireRole('investigating_officer')(req, makeRes(), () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('deriveActor and toPublicUser prevent spoofing and passwordHash leakage', () => {
  const derived = deriveActor({ id: '507f1f77bcf86cd799439022', name: 'Meena', role: 'submitter' });
  assert.equal(derived.actor, 'Meena');
  assert.equal(derived.actorRole, 'Party');
  assert.equal(deriveActor(USER).actorRole, 'Expert');

  const pub = toPublicUser({ ...USER, _id: USER.id, passwordHash: 'salt:secret' });
  assert.equal('passwordHash' in pub, false);
});
