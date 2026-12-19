import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { inspectWhatsAppZip, sanitizeZipEntryPath } from '../src/lib/zipReader.js';

/**
 * Minimal synthetic STORE-method ZIP builder for offline unit testing.
 */
function buildTestZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const contentBuf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8); // STORE
    localHeader.writeUInt32LE(contentBuf.length, 18);
    localHeader.writeUInt32LE(contentBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10); // STORE
    centralHeader.writeUInt32LE(contentBuf.length, 20);
    centralHeader.writeUInt32LE(contentBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, contentBuf);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + contentBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

test('extracts chat .txt and hashes media attachment separately in memory', () => {
  const chatContent =
    '24/10/2026, 09:10 am - Messages and calls are end-to-end encrypted.\n24/10/2026, 09:12 pm - Rahul: Voice note attached\n';
  const voiceBytes = Buffer.from('fake-opus-audio-bytes-12345');
  const expectedVoiceHash = crypto.createHash('sha256').update(voiceBytes).digest('hex');

  const zipBuf = buildTestZip([
    { name: '_chat.txt', data: chatContent },
    { name: 'PTT-20261024-WA0001.opus', data: voiceBytes },
  ]);

  const result = inspectWhatsAppZip(zipBuf);
  assert.equal(result.chatFilename, '_chat.txt');
  assert.equal(result.chatText, chatContent);
  assert.equal(result.attachments.length, 1);
  assert.equal(result.attachments[0].filename, 'PTT-20261024-WA0001.opus');
  assert.equal(result.attachments[0].mimeType, 'audio/ogg');
  assert.equal(result.attachments[0].sizeBytes, voiceBytes.length);
  assert.equal(result.attachments[0].sha256, expectedVoiceHash);
});

test('rejects zip-slip path traversal and absolute paths', () => {
  assert.throws(() => sanitizeZipEntryPath('../evil.txt'), /traversal/i);
  assert.throws(() => sanitizeZipEntryPath('sub/../../evil.txt'), /traversal/i);
  assert.throws(() => sanitizeZipEntryPath('/etc/passwd'), /absolute/i);
  assert.throws(() => sanitizeZipEntryPath('C:\\Windows\\system32\\cmd.exe'), /absolute/i);

  const evilZip = buildTestZip([{ name: '../evil.txt', data: 'boom' }]);
  assert.throws(() => inspectWhatsAppZip(evilZip), /traversal/i);
});

test('enforces max entry count limit (zip bomb guard)', () => {
  const zipBuf = buildTestZip([
    { name: 'a.txt', data: '1' },
    { name: 'b.txt', data: '2' },
  ]);
  assert.throws(() => inspectWhatsAppZip(zipBuf, { maxEntries: 1 }), /entry limit/i);
});
