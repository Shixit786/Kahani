import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWhatsAppChat } from '../src/lib/whatsappParser.js';

const UPLOAD_DATE = new Date('2026-10-24T12:00:00Z');

test('parses Android export with U+202F before am/pm without false mixed_unicode_spaces flag', () => {
  const raw = [
    '24/10/2026, 09:10\u202Fam - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
    '24/10/2026, 09:12\u202Fpm - +91 98765 43210: Meeting confirmed',
    '24/10/2026, 09:15\u202Fpm - +91 99112 23344: Noted.',
  ].join('\n');

  const res = parseWhatsAppChat(raw, UPLOAD_DATE);
  assert.equal(res.messages.length, 3);
  assert.equal(res.dateOrder, 'DMY');
  assert.equal(res.messages[1].time, '09:12 pm');
  assert.equal(res.redFlags.length, 0);
});

test('parses iOS bracketed [date, time] export with seconds and 24h time', () => {
  const raw = [
    '[5/5/26, 10:30:01\u202FPM] Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
    '[5/5/26, 10:30:15\u202FPM] +91 98765 43210: Hello with seconds',
    '[5/5/26, 22:31:00] +91 99112 23344: 24h check',
  ].join('\n');

  const res = parseWhatsAppChat(raw, UPLOAD_DATE);
  assert.equal(res.messages.length, 3);
  assert.equal(res.dateOrder, 'AMBIGUOUS');
  assert.ok(res.redFlags.some((f) => f.id === 'date_format_ambiguous' && f.severity === 'LOW'));
});

test('parses WhatsApp Web bracketed [time, date] format with bare encryption header', () => {
  const raw = [
    'Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
    '[10:15\u202Fpm, 24/10/2026] +91 98765 43210: Raw web header',
    '[10:16 pm, 24/10/2026] +91 99112 23344: Reply',
  ].join('\n');

  const res = parseWhatsAppChat(raw, UPLOAD_DATE);
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].date, '24/10/2026');
  assert.equal(res.messages[0].time, '10:15 pm');
  assert.ok(!res.redFlags.some((f) => f.id === 'unparseable_lines'));
});

test('flags zero-width (U+200B) and bidi override (U+202E) as HIGH severity', () => {
  const raw = [
    '24/10/2026, 09:10 am - Messages and calls are end-to-end encrypted.',
    '24/10/2026, 09:12 pm - +91 98765 43210: Pay \u200Bnow\u202E005',
  ].join('\n');

  const res = parseWhatsAppChat(raw, UPLOAD_DATE);
  const flag = res.redFlags.find((f) => f.id === 'suspicious_unicode_chars');
  assert.ok(flag);
  assert.equal(flag.severity, 'HIGH');
  assert.match(flag.description, /U\+200B/);
  assert.match(flag.description, /U\+202E/);
});

test('flags Word Joiner (U+2060) separately as LOW severity without triggering HIGH suspicious flag', () => {
  const raw = [
    '24/10/2026, 09:10 am - Messages and calls are end-to-end encrypted.',
    '24/10/2026, 09:12 pm - +91 98765 43210: Bullet list:',
    '- \u2060ID cards will be available soon',
    '- \u2060All teams will be mentored',
  ].join('\n');

  const res = parseWhatsAppChat(raw, UPLOAD_DATE);
  const highFlag = res.redFlags.find((f) => f.id === 'suspicious_unicode_chars');
  const wjFlag = res.redFlags.find((f) => f.id === 'word_joiner_chars');
  assert.equal(highFlag, undefined);
  assert.ok(wjFlag);
  assert.equal(wjFlag.severity, 'LOW');
});

test('empty_file red flag follows standard { id, severity, title, description } schema', () => {
  const res = parseWhatsAppChat('');
  assert.equal(res.messages.length, 0);
  const flag = res.redFlags[0];
  assert.equal(flag.id, 'empty_file');
  assert.equal(flag.severity, 'HIGH');
  assert.ok(flag.title);
  assert.ok(flag.description);
});
