import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidObjectId,
  requireObjectIdParam,
  getAllowedOrigins,
  isOriginAllowed,
  buildPublicVerifyPayload,
  toWinAnsiSafe,
} from '../src/lib/security.js';

test('CORS allowlist allows localhost & extension, blocks untrusted origins', () => {
  const allowed = getAllowedOrigins({ FRONTEND_URL: 'http://localhost:5173' });
  assert.equal(isOriginAllowed('http://localhost:5173', allowed, {}), true);
  assert.equal(isOriginAllowed('http://127.0.0.1:5173', allowed, {}), true);
  assert.equal(isOriginAllowed('chrome-extension://abcdef', allowed, {}), true);
  assert.equal(isOriginAllowed('https://evil.example.com', allowed, {}), false);

  const custom = getAllowedOrigins({ ALLOWED_ORIGINS: 'https://kahani.example' });
  assert.equal(isOriginAllowed('https://kahani.example', custom, {}), true);
  assert.equal(isOriginAllowed('http://localhost:5173', custom, {}), false);
});

test('isValidObjectId & requireObjectIdParam reject invalid IDs with HTTP 400', () => {
  assert.equal(isValidObjectId('507f1f77bcf86cd799439011'), true);
  assert.equal(isValidObjectId('not-an-id'), false);
  assert.equal(isValidObjectId('123456789012'), false);
  assert.equal(isValidObjectId('../../etc/passwd'), false);

  const mw = requireObjectIdParam('id');
  let status = null;
  let nextCalled = false;
  mw(
    { params: { id: 'bad-id' } },
    { status(s) { status = s; return this; }, json() { return this; } },
    () => { nextCalled = true; }
  );
  assert.equal(status, 400);
  assert.equal(nextCalled, false);
});

test('buildPublicVerifyPayload strips sensitive fields and downgrades tokenless verified TSA', () => {
  const payload = buildPublicVerifyPayload(
    {
      _id: '507f1f77bcf86cd799439011',
      caseId: '507f1f77bcf86cd799439012',
      filename: 'chat.txt',
      sizeBytes: 512,
      mimeType: 'text/plain',
      sha256: 'a'.repeat(64),
      deviceType: 'Mobile',
      trustLevel: 'LOW',
      createdAt: '2026-10-24T09:00:00Z',
      storagePath: '/secret/uploads/chat.txt',
      uploaderIp: '203.0.113.10',
      userAgent: 'SecretUA/1.0',
      uploadedBy: 'Private Person',
      tsaStatus: 'verified',
      tsaToken: null,
      tsaTime: '2026-10-24T09:01:00Z',
    },
    { caseDoc: { title: 'Public Title', partyAddress: 'Secret Address' }, chainResult: { ok: true }, eventCount: 2 }
  );

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('storagePath'), false);
  assert.equal(serialized.includes('uploaderIp'), false);
  assert.equal(serialized.includes('203.0.113.10'), false);
  assert.equal(serialized.includes('userAgent'), false);
  assert.equal(serialized.includes('Secret Address'), false);
  assert.equal(payload.tsa.tsaStatus, 'pending');
  assert.equal(payload.tsa.tsaTime, null);
});

test('toWinAnsiSafe normalizes punctuation and replaces non-WinAnsi characters safely', () => {
  const out = toWinAnsiSafe('कहानी — “Quote” 🙂\nNext\u202FPM');
  assert.ok(!out.includes('\n'));
  assert.ok(!out.includes('\u202F'));
  assert.ok(!/[^\x20-\x7E\xA0-\xFF]/.test(out));
});
