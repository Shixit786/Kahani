import crypto from 'crypto';
import path from 'path';
import zlib from 'zlib';

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

const DEFAULT_MAX_ENTRIES = 500;
const DEFAULT_MAX_ENTRY_BYTES = 50 * 1024 * 1024; // 50 MB per entry
const DEFAULT_MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB total uncompressed

const EXT_MIME_MAP = {
  '.txt': 'text/plain',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.3gp': 'video/3gpp',
  '.pdf': 'application/pdf',
  '.vcf': 'text/vcard',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/**
 * Detect whether a file looks like a ZIP archive by extension, MIME type, or PK magic bytes.
 */
export function isZipFile(filename = '', mimeType = '', headerBuf = null) {
  const lowerName = String(filename).toLowerCase();
  const lowerMime = String(mimeType).toLowerCase();
  if (lowerName.endsWith('.zip')) return true;
  if (lowerMime.includes('zip')) return true;
  if (Buffer.isBuffer(headerBuf) && headerBuf.length >= 4) {
    return (
      headerBuf[0] === 0x50 &&
      headerBuf[1] === 0x4b &&
      (headerBuf[2] === 0x03 || headerBuf[2] === 0x05 || headerBuf[2] === 0x07) &&
      (headerBuf[3] === 0x04 || headerBuf[3] === 0x06 || headerBuf[3] === 0x08)
    );
  }
  return false;
}

/**
 * Strictly reject zip-slip / path traversal, absolute paths, drive prefixes, and null bytes.
 * Returns normalized safe POSIX relative path or throws an Error.
 */
export function sanitizeZipEntryPath(rawName) {
  if (typeof rawName !== 'string' || rawName.length === 0) {
    throw new Error('Unsafe ZIP entry: empty filename');
  }
  if (rawName.includes('\0')) {
    throw new Error('Unsafe ZIP entry: null byte in filename');
  }

  const normalized = rawName.replace(/\\/g, '/');

  if (
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.startsWith('//')
  ) {
    throw new Error(`Unsafe ZIP entry path (absolute path rejected): ${rawName}`);
  }

  const segments = normalized.split('/').filter((s) => s.length > 0 && s !== '.');
  for (const seg of segments) {
    if (seg === '..') {
      throw new Error(`Unsafe ZIP entry path (path traversal rejected): ${rawName}`);
    }
  }

  return normalized.endsWith('/')
    ? segments.join('/') + '/'
    : segments.join('/');
}

function guessMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return EXT_MIME_MAP[ext] || 'application/octet-stream';
}

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      return i;
    }
  }
  return -1;
}

function pickChatEntry(textEntries) {
  if (textEntries.length === 0) return null;
  const preferred = textEntries.find((e) => {
    const base = path.posix.basename(e.filename).toLowerCase();
    return base === '_chat.txt' || base.startsWith('whatsapp chat');
  });
  if (preferred) return preferred;
  // Otherwise pick the largest .txt entry
  return [...textEntries].sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
}

/**
 * Safely inspect a WhatsApp .zip archive completely in memory (never writes untrusted paths to disk).
 * Extracts the primary chat `.txt` text and computes SHA-256 hashes for every media attachment.
 *
 * @param {Buffer} zipBuffer
 * @param {{ maxEntries?: number, maxEntryBytes?: number, maxTotalBytes?: number }} [options]
 * @returns {{
 *   chatFilename: string | null,
 *   chatText: string | null,
 *   attachments: Array<{ filename: string, sizeBytes: number, mimeType: string, extension: string, sha256: string }>,
 *   totalEntries: number,
 *   totalExtractedBytes: number,
 * }}
 */
export function inspectWhatsAppZip(zipBuffer, options = {}) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('Invalid ZIP archive: buffer too small');
  }

  const maxEntries = Number(options.maxEntries) || DEFAULT_MAX_ENTRIES;
  const maxEntryBytes = Number(options.maxEntryBytes) || DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes = Number(options.maxTotalBytes) || DEFAULT_MAX_TOTAL_BYTES;

  const eocdOffset = findEocdOffset(zipBuffer);
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: missing End of Central Directory record');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > maxEntries) {
    throw new Error(`ZIP archive exceeds maximum entry limit (${totalEntries} > ${maxEntries})`);
  }
  if (cdOffset >= zipBuffer.length) {
    throw new Error('Invalid ZIP archive: corrupt central directory offset');
  }

  let cursor = cdOffset;
  let totalExtractedBytes = 0;
  const textEntries = [];
  const otherEntries = [];

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuffer.length || zipBuffer.readUInt32LE(cursor) !== CEN_SIG) {
      throw new Error('Invalid ZIP archive: corrupt central directory header');
    }

    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > zipBuffer.length) {
      throw new Error('Invalid ZIP archive: truncated entry filename');
    }

    const rawName = zipBuffer.subarray(nameStart, nameEnd).toString('utf8');
    cursor = nameEnd + extraLen + commentLen;

    // Validate path BEFORE skipping directories/metadata so traversal names always fail
    const safeName = sanitizeZipEntryPath(rawName);
    if (!safeName || safeName.endsWith('/') || safeName.startsWith('__MACOSX/')) {
      continue;
    }

    if (uncompressedSize > maxEntryBytes) {
      throw new Error(`ZIP entry exceeds size limit (${safeName}: ${uncompressedSize} bytes)`);
    }
    if (totalExtractedBytes + uncompressedSize > maxTotalBytes) {
      throw new Error('ZIP archive exceeds total uncompressed size limit');
    }

    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== LOC_SIG) {
      throw new Error(`Invalid ZIP archive: corrupt local file header for ${safeName}`);
    }

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) {
      throw new Error(`Invalid ZIP archive: truncated data for ${safeName}`);
    }

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    let content;

    if (compressionMethod === 0) {
      if (compressedSlice.length > maxEntryBytes) {
        throw new Error(`ZIP entry exceeds size limit (${safeName})`);
      }
      content = compressedSlice;
    } else if (compressionMethod === 8) {
      try {
        content = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: Math.min(maxEntryBytes, maxTotalBytes - totalExtractedBytes) + 1,
        });
      } catch (err) {
        throw new Error(`Failed to inflate ZIP entry ${safeName} (possible zip bomb or corruption): ${err.message}`);
      }
      if (content.length > maxEntryBytes) {
        throw new Error(`ZIP entry inflated past size limit (${safeName})`);
      }
    } else {
      throw new Error(`Unsupported ZIP compression method (${compressionMethod}) for ${safeName}`);
    }

    totalExtractedBytes += content.length;
    if (totalExtractedBytes > maxTotalBytes) {
      throw new Error('ZIP archive inflated past total uncompressed size limit');
    }

    const ext = path.extname(safeName).toLowerCase();
    const sha256 = crypto.createHash('sha256').update(content).digest('hex');
    const meta = {
      filename: safeName,
      sizeBytes: content.length,
      mimeType: guessMimeType(safeName),
      extension: ext || '',
      sha256,
    };

    if (ext === '.txt') {
      textEntries.push({ ...meta, text: content.toString('utf8') });
    } else {
      otherEntries.push(meta);
    }
  }

  const chatEntry = pickChatEntry(textEntries);
  const secondaryTexts = textEntries
    .filter((e) => e !== chatEntry)
    .map(({ text: _text, ...meta }) => meta);

  return {
    chatFilename: chatEntry ? chatEntry.filename : null,
    chatText: chatEntry ? chatEntry.text : null,
    attachments: [...secondaryTexts, ...otherEntries],
    totalEntries,
    totalExtractedBytes,
  };
}
