import crypto from 'crypto';

/**
 * WhatsApp Chat Forensic Parser
 * Parses:
 *  - Android ("24/10/26, 10:15 pm - Name: text")
 *  - iOS / Standard bracketed ("[24/10/26, 10:15:03 PM] Name: text")
 *  - WhatsApp Web bracketed ("[10:15 pm, 24/10/2026] Name: text")
 * Normalizes multi-line messages and timestamp Unicode spaces (U+202F / U+00A0),
 * computes line-level SHA-256 hashes, handles 12h/24h times and DMY/MDY locale
 * ambiguity, and detects forensic red flags.
 */

const DATE_PATTERN = '\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}';
const TIME_PATTERN = '\\d{1,2}:\\d{2}(?::\\d{2})?(?:[ \\u202F\\u00A0]?[apAP][mM])?';

// Android: 24/10/26, 10:15 pm - Sender: Message or 24/10/2026, 22:15:22 - Sender: Message
const ANDROID_HEADER_REGEX = new RegExp(
  `^(${DATE_PATTERN}),?[ \\u00A0]+(${TIME_PATTERN})[ \\u00A0]+-[ \\u00A0]+(.+)$`
);

// iOS / standard bracketed [date, time]: [24/10/26, 10:15:03 PM] Sender: Message
// Also permits optional " - " after "]" seen in some exported system lines
const IOS_HEADER_REGEX = new RegExp(
  `^\\[(${DATE_PATTERN}),?[ \\u00A0]+(${TIME_PATTERN})\\][ \\u00A0]+(?:-\\s+)?(.+)$`
);

// WhatsApp Web bracketed [time, date]: [10:15 pm, 24/10/2026] Sender: Message
const WEB_HEADER_REGEX = new RegExp(
  `^\\[(${TIME_PATTERN}),?[ \\u00A0]+(${DATE_PATTERN})\\][ \\u00A0]+(?:-\\s+)?(.+)$`
);

// Genuinely suspicious invisible / zero-width / bidirectional override characters.
// Intentionally excludes U+202F/U+00A0 in timestamps, U+200D (ZWJ used by composite emojis),
// and U+2060 (Word Joiner — tracked separately at LOW severity below).
const SUSPICIOUS_INVISIBLE_REGEX = /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const WORD_JOINER_REGEX = /\u2060/g;

/**
 * Normalize legitimate non-breaking spaces (U+202F, U+00A0) inside a timestamp
 * string to standard ASCII space so downstream hashing and parsing are consistent.
 */
function normalizeTimestamp(rawTime) {
  return rawTime.replace(/[\u202F\u00A0]/g, ' ').trim();
}

/**
 * Determine whether dates in parsed entries follow DMY, MDY, MIXED, or AMBIGUOUS order.
 */
function detectDateOrder(entries) {
  let seenDmyOnly = false;
  let seenMdyOnly = false;

  for (const m of entries) {
    const parts = m.date.split('/');
    if (parts.length !== 3) continue;
    const first = parseInt(parts[0], 10);
    const second = parseInt(parts[1], 10);
    if (Number.isNaN(first) || Number.isNaN(second)) continue;

    if (first > 12 && second <= 12) seenDmyOnly = true;
    else if (second > 12 && first <= 12) seenMdyOnly = true;
  }

  if (seenDmyOnly && seenMdyOnly) return 'MIXED';
  if (seenMdyOnly) return 'MDY';
  if (seenDmyOnly) return 'DMY';
  return 'AMBIGUOUS';
}

/**
 * Parse date + normalized 12h/24h time string into epoch milliseconds.
 * Falls back to DMY when dateOrder is AMBIGUOUS or MIXED (Indian/BSA default).
 */
function parseDateTimeMs(dateStr, timeStr, dateOrder = 'DMY') {
  const dateParts = dateStr.split('/');
  if (dateParts.length !== 3) return null;

  let year = parseInt(dateParts[2], 10);
  if (Number.isNaN(year)) return null;
  if (year < 100) year += 2000;

  const p0 = parseInt(dateParts[0], 10);
  const p1 = parseInt(dateParts[1], 10);
  if (Number.isNaN(p0) || Number.isNaN(p1)) return null;

  let day = p0;
  let month = p1;
  if (dateOrder === 'MDY' || (dateOrder === 'MIXED' && p1 > 12 && p0 <= 12)) {
    month = p0;
    day = p1;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  let hour = 0;
  let minute = 0;
  let second = 0;

  if (timeStr) {
    const tMatch = normalizeTimestamp(timeStr).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([apAP][mM]))?$/);
    if (tMatch) {
      hour = parseInt(tMatch[1], 10);
      minute = parseInt(tMatch[2], 10);
      second = tMatch[3] ? parseInt(tMatch[3], 10) : 0;
      const meridiem = tMatch[4]?.toLowerCase();
      if (meridiem === 'pm' && hour < 12) hour += 12;
      else if (meridiem === 'am' && hour === 12) hour = 0;
    }
  }

  const dt = new Date(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.getTime();
}

function recordSuspiciousChars(text, lineNumber, hitsMap) {
  if (!text) return;
  SUSPICIOUS_INVISIBLE_REGEX.lastIndex = 0;
  let m;
  while ((m = SUSPICIOUS_INVISIBLE_REGEX.exec(text)) !== null) {
    const code = `U+${m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    if (!hitsMap.has(code)) hitsMap.set(code, new Set());
    hitsMap.get(code).add(lineNumber);
  }
}

function recordWordJoiners(text, lineNumber, lineSet) {
  if (!text) return;
  WORD_JOINER_REGEX.lastIndex = 0;
  if (WORD_JOINER_REGEX.test(text)) {
    lineSet.add(lineNumber);
  }
}

export function parseWhatsAppChat(rawText, uploadDate = new Date()) {
  if (!rawText || typeof rawText !== 'string') {
    return {
      messages: [],
      redFlags: [
        {
          id: 'empty_file',
          severity: 'HIGH',
          title: 'Empty or Invalid Chat File',
          description: 'Chat file is empty or invalid.',
        },
      ],
      senders: [],
      deletions: 0,
      edits: 0,
      systemEvents: 0,
      dateOrder: 'AMBIGUOUS',
    };
  }

  // Strip a single leading UTF-8 BOM if present at the very start of the file
  const sanitizedText = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const lines = sanitizedText.split(/\r?\n/);
  const parsedEntries = [];
  let currentEntry = null;
  const unparseableLines = [];

  // Red flag tracking
  let hasEncryptionHeader = false;
  let androidFormatCount = 0;
  let iosFormatCount = 0;
  let u202fSpaceCount = 0;
  let normalSpaceCount = 0;
  const suspiciousUnicodeHits = new Map(); // codePoint -> Set(lineNumbers)
  const wordJoinerLines = new Set(); // lines containing U+2060 (LOW severity)
  let editedCount = 0;
  let deletedCount = 0;
  let systemEventCount = 0;
  let hasDisappearingMessages = false;
  let securityCodeChanged = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    let match = line.match(ANDROID_HEADER_REGEX);
    let format = 'android';
    let datePart = '';
    let rawTimePart = '';
    let rest = '';

    if (match) {
      [, datePart, rawTimePart, rest] = match;
    } else if ((match = line.match(IOS_HEADER_REGEX))) {
      format = 'ios';
      [, datePart, rawTimePart, rest] = match;
    } else if ((match = line.match(WEB_HEADER_REGEX))) {
      format = 'ios';
      [, rawTimePart, datePart, rest] = match;
    }

    if (match) {
      if (format === 'android') androidFormatCount++;
      if (format === 'ios') iosFormatCount++;

      // Only compare U+202F vs literal ASCII space before AM/PM inside timestamp headers
      // (JS \s includes \u202F, so using a literal space avoids false positives).
      if (/\u202F[apAP][mM]/.test(rawTimePart)) {
        u202fSpaceCount++;
      } else if (/ [apAP][mM]/.test(rawTimePart)) {
        normalSpaceCount++;
      }

      const timePart = normalizeTimestamp(rawTimePart);
      const colonIdx = rest.indexOf(': ');

      let sender = '';
      let text = '';
      let type = 'message';

      if (colonIdx !== -1) {
        sender = rest.slice(0, colonIdx).trim();
        text = rest.slice(colonIdx + 2);
      } else {
        // System event (no colon separator)
        type = 'system';
        sender = 'System';
        text = rest.trim();
      }

      // Check for suspicious invisible / bidi characters (HIGH) and Word Joiner U+2060 (LOW)
      recordSuspiciousChars(sender, i + 1, suspiciousUnicodeHits);
      recordSuspiciousChars(text, i + 1, suspiciousUnicodeHits);
      recordWordJoiners(sender, i + 1, wordJoinerLines);
      recordWordJoiners(text, i + 1, wordJoinerLines);

      // Check for encryption header
      if (
        text.includes('Messages and calls are end-to-end encrypted') ||
        text.includes('end-to-end encrypted')
      ) {
        hasEncryptionHeader = true;
        type = 'system';
      }

      // Classify message contents
      if (text.includes('<Media omitted>') || text.includes('(file attached)')) {
        type = 'media';
      } else if (
        text.includes('This message was deleted') ||
        text.includes('You deleted this message')
      ) {
        type = 'deleted';
        deletedCount++;
      } else if (text.includes('<This message was edited>') || text.endsWith(' (edited)')) {
        type = 'edited';
        editedCount++;
      } else if (
        text.includes('security code changed') ||
        text.includes('security code has changed') ||
        text.includes('changed their phone number')
      ) {
        type = 'system';
        securityCodeChanged = true;
        systemEventCount++;
      } else if (
        text.includes('disappearing messages') ||
        text.includes('turned on disappearing messages')
      ) {
        type = 'system';
        hasDisappearingMessages = true;
        systemEventCount++;
      } else if (type === 'system') {
        systemEventCount++;
      }

      // Compute normalized line hash
      const normalizedStr = `${datePart.trim()}|${timePart}|${sender.trim()}|${text.trim()}`;
      const lineHash = crypto.createHash('sha256').update(normalizedStr).digest('hex');

      if (currentEntry) {
        parsedEntries.push(currentEntry);
      }

      currentEntry = {
        lineIndex: i + 1,
        date: datePart.trim(),
        time: timePart,
        sender: sender.trim(),
        text: text,
        type,
        lineHash,
      };
    } else if (
      !currentEntry &&
      line.includes('Messages and calls are end-to-end encrypted')
    ) {
      // Bare encryption header line (emitted by WhatsApp Web/Desktop & Kahani extension)
      hasEncryptionHeader = true;
      systemEventCount++;
      recordSuspiciousChars(line, i + 1, suspiciousUnicodeHits);
      recordWordJoiners(line, i + 1, wordJoinerLines);
    } else {
      recordSuspiciousChars(line, i + 1, suspiciousUnicodeHits);
      recordWordJoiners(line, i + 1, wordJoinerLines);
      // Continuation of previous message (multi-line message)
      if (currentEntry) {
        currentEntry.text += '\n' + line;
        // Update line hash with appended text
        const normalizedStr = `${currentEntry.date}|${currentEntry.time}|${currentEntry.sender}|${currentEntry.text.trim()}`;
        currentEntry.lineHash = crypto.createHash('sha256').update(normalizedStr).digest('hex');
      } else {
        unparseableLines.push({ lineIndex: i + 1, text: line });
      }
    }
  }

  if (currentEntry) {
    parsedEntries.push(currentEntry);
  }

  // Sender extraction and phone check
  const senderSet = new Set();
  const senders = [];
  parsedEntries.forEach((m) => {
    if (m.sender && m.sender !== 'System' && !senderSet.has(m.sender)) {
      senderSet.add(m.sender);
      // Determine if sender has phone number format (e.g. +91 98765 43210 or 9876543210)
      const isPhone = /^[+]?[\d\s-]{10,}$/.test(m.sender);
      senders.push({
        label: m.sender,
        phoneNumber: isPhone ? m.sender : '',
        source: isPhone ? 'in-file' : 'user-entered',
      });
    }
  });

  // Forensic Red Flags Detection
  const redFlags = [];

  // Flag 1: Missing encryption header
  if (!hasEncryptionHeader) {
    redFlags.push({
      id: 'missing_encryption_header',
      severity: 'MEDIUM',
      title: 'Missing Encryption Header',
      description:
        'Standard WhatsApp exports begin with "Messages and calls are end-to-end encrypted". Its absence suggests the export may have been cropped or manually drafted.',
    });
  }

  // Flag 2: Mixed date/time formats
  if (androidFormatCount > 0 && iosFormatCount > 0) {
    redFlags.push({
      id: 'mixed_formats',
      severity: 'HIGH',
      title: 'Mixed Android & iOS Message Formats',
      description: `Detected ${androidFormatCount} Android headers and ${iosFormatCount} iOS headers in the same export. A single native export never mixes operating system formats.`,
    });
  }

  // Flag 3: Mixed U+202F vs standard ASCII space before am/pm in timestamp headers
  if (u202fSpaceCount > 0 && normalSpaceCount > 0) {
    redFlags.push({
      id: 'mixed_unicode_spaces',
      severity: 'MEDIUM',
      title: 'Mixed Unicode Space Encodings',
      description: `Timestamp headers mix standard spaces (${normalSpaceCount}) and narrow non-breaking spaces U+202F (${u202fSpaceCount}) before AM/PM. This often occurs when copy-pasting from multiple sources.`,
    });
  }

  // Flag 3b: Suspicious invisible / zero-width / bidirectional override characters in message content
  if (suspiciousUnicodeHits.size > 0) {
    const details = Array.from(suspiciousUnicodeHits.entries())
      .map(([code, lineSet]) => `${code} (line ${Array.from(lineSet).slice(0, 5).join(', ')})`)
      .join('; ');
    redFlags.push({
      id: 'suspicious_unicode_chars',
      severity: 'HIGH',
      title: 'Suspicious Invisible / Bidi Control Characters',
      description: `Detected hidden zero-width or bidirectional formatting characters outside timestamp headers: ${details}. These can obscure or spoof displayed text.`,
    });
  }

  // Flag 3c: Word Joiner (U+2060) — LOW informational notice (common in bullet lists / iOS copy-paste)
  if (wordJoinerLines.size > 0) {
    const linesPreview = Array.from(wordJoinerLines).slice(0, 8).join(', ');
    redFlags.push({
      id: 'word_joiner_chars',
      severity: 'LOW',
      title: 'Word Joiner Formatting Characters (U+2060)',
      description: `Detected Unicode Word Joiner (U+2060) on line(s) ${linesPreview}. Commonly introduced by WhatsApp, iOS, or bullet-list copy-paste formatting to prevent line breaks; verify context rather than assuming tampering.`,
    });
  }

  // Flag 4: Unparseable lines
  if (unparseableLines.length > 0) {
    redFlags.push({
      id: 'unparseable_lines',
      severity: 'MEDIUM',
      title: `${unparseableLines.length} Unparseable / Orphan Lines`,
      description: 'Found lines prior to any valid message timestamp header.',
    });
  }

  // Flag 5: Senders with name only (no phone number)
  const nameOnlySenders = senders.filter((s) => !s.phoneNumber);
  if (nameOnlySenders.length > 0) {
    redFlags.push({
      id: 'sender_name_only',
      severity: 'MEDIUM',
      title: 'Contact Saved by Name Only',
      description: `Senders [${nameOnlySenders.map((s) => s.label).join(', ')}] appear as names without an international phone number. Anyone can rename an address book entry. Corroboration via telecom records is advised.`,
    });
  }

  // Flag 6: Edited messages
  if (editedCount > 0) {
    redFlags.push({
      id: 'edited_messages',
      severity: 'LOW',
      title: `${editedCount} Edited Message(s)`,
      description: 'Contains messages modified after initial transmission. Original pre-edit content is not preserved in export.',
    });
  }

  // Flag 7: Security code or phone number changes
  if (securityCodeChanged) {
    redFlags.push({
      id: 'security_code_changed',
      severity: 'MEDIUM',
      title: 'Security Code or SIM Reinstall Event',
      description: 'One or more participants reinstalled WhatsApp, changed devices, or swapped SIM cards during the chat window.',
    });
  }

  // Flag 8: Disappearing messages
  if (hasDisappearingMessages) {
    redFlags.push({
      id: 'disappearing_messages',
      severity: 'LOW',
      title: 'Disappearing Messages Active',
      description: 'Disappearing messages feature was enabled during conversation history.',
    });
  }

  // Detect date order locale (DMY / MDY / MIXED / AMBIGUOUS)
  const dateOrder = detectDateOrder(parsedEntries);
  if (dateOrder === 'MIXED') {
    redFlags.push({
      id: 'date_order_mixed',
      severity: 'HIGH',
      title: 'Mixed DD/MM and MM/DD Date Formats',
      description:
        'Chat contains dates that require both DD/MM and MM/DD interpretation. A native export uses one consistent locale format.',
    });
  } else if (dateOrder === 'AMBIGUOUS' && parsedEntries.length > 0) {
    redFlags.push({
      id: 'date_format_ambiguous',
      severity: 'LOW',
      title: 'Ambiguous Date Order (DD/MM vs MM/DD)',
      description:
        'All dates have day and month values ≤ 12, so DD/MM and MM/DD cannot be distinguished automatically. Defaulted to DD/MM (Indian locale).',
    });
  }

  // Flag 9: Chronological order check (uses date + 12h/24h time-of-day)
  let isNonChronological = false;
  let prevTimestamp = null;
  for (const m of parsedEntries) {
    const curDate = parseDateTimeMs(m.date, m.time, dateOrder);
    if (curDate !== null) {
      if (prevTimestamp !== null && curDate < prevTimestamp) {
        isNonChronological = true;
        break;
      }
      prevTimestamp = curDate;
    }
  }

  if (isNonChronological) {
    redFlags.push({
      id: 'non_chronological',
      severity: 'HIGH',
      title: 'Non-Chronological Message Order',
      description: 'Timestamps do not progress strictly forward in time. Messages appear out of sequence.',
    });
  }

  // Flag 10: >24h gap between last message and upload date
  if (parsedEntries.length > 0) {
    const last = parsedEntries[parsedEntries.length - 1];
    const lastMsgMs = parseDateTimeMs(last.date, last.time, dateOrder);
    if (lastMsgMs !== null) {
      const diffHours = (uploadDate.getTime() - lastMsgMs) / (1000 * 60 * 60);
      if (diffHours > 24) {
        redFlags.push({
          id: 'export_delay',
          severity: 'LOW',
          title: `Export Gap (>24h)`,
          description: `Last message occurred ${Math.floor(diffHours / 24)} day(s) before upload into repository. Verify if subsequent messages were omitted.`,
        });
      }
    }
  }

  return {
    messages: parsedEntries,
    redFlags,
    senders,
    deletions: deletedCount,
    edits: editedCount,
    systemEvents: systemEventCount,
    dateOrder,
  };
}
