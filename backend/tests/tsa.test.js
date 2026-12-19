import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { getFreeTsaToken } from '../src/lib/tsa.js';

const TEST_HASH = crypto.createHash('sha256').update('kahani-unit-test').digest('hex');

test('returns failed for invalid SHA-256 hex digest or invalid URL', async () => {
  const badHash = await getFreeTsaToken('not-a-hash');
  assert.equal(badHash.tsaStatus, 'failed');
  assert.equal(badHash.tokenBase64, null);
  assert.ok(badHash.tsaError);

  const badUrl = await getFreeTsaToken(TEST_HASH, { url: 'invalid-url' });
  assert.equal(badUrl.tsaStatus, 'failed');
  assert.equal(badUrl.tokenBase64, null);
  assert.ok(badUrl.tsaError);
});

test('returns pending when TSA port is unreachable', async () => {
  const res = await getFreeTsaToken(TEST_HASH, { url: 'http://127.0.0.1:1/tsr', timeoutMs: 1500 });
  assert.equal(res.tsaStatus, 'pending');
  assert.equal(res.tokenBase64, null);
  assert.ok(res.tsaError);
});

test('returns pending on timeout and failed on malformed HTTP 200 HTML', async () => {
  const hangServer = http.createServer(() => {});
  await new Promise((r) => hangServer.listen(0, '127.0.0.1', r));
  try {
    const port = hangServer.address().port;
    const res = await getFreeTsaToken(TEST_HASH, { url: `http://127.0.0.1:${port}/tsr`, timeoutMs: 200 });
    assert.equal(res.tsaStatus, 'pending');
    assert.match(res.tsaError, /timed out/i);
  } finally {
    hangServer.close();
  }

  const fakeOkServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html>not a TSR</html>');
  });
  await new Promise((r) => fakeOkServer.listen(0, '127.0.0.1', r));
  try {
    const port = fakeOkServer.address().port;
    const res = await getFreeTsaToken(TEST_HASH, { url: `http://127.0.0.1:${port}/tsr`, timeoutMs: 1500 });
    assert.equal(res.tsaStatus, 'failed');
    assert.equal(res.tokenBase64, null);
    assert.match(res.tsaError, /ASN\.1 DER/);
  } finally {
    fakeOkServer.close();
  }
});
