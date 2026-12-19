import http from 'http';
import https from 'https';
import Evidence from '../models/Evidence.js';
import CustodyEvent from '../models/CustodyEvent.js';
import { appendCustodyEvent } from './integrity.js';

const DEFAULT_TSA_URL = process.env.TSA_URL || 'https://freetsa.org/tsr';
const DEFAULT_TIMEOUT_MS = Number(process.env.TSA_TIMEOUT_MS) || 9000;
const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;

// Transient network errors where TSA should stay "pending" so retry is obvious
const TRANSIENT_NET_CODES = new Set([
  'ETIMEDOUT',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

// ---------------------------------------------------------------------------
// Minimal DER helpers (RFC 3161 TimeStampReq / TimeStampResp)
// ---------------------------------------------------------------------------

function encodeDerLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derWrap(tag, content) {
  return Buffer.concat([Buffer.from([tag]), encodeDerLength(content.length), content]);
}

function buildTimeStampReq(hashBytes) {
  // AlgorithmIdentifier for SHA-256 (OID 2.16.840.1.101.3.4.2.1 + NULL)
  const sha256AlgId = Buffer.from('300d06096086480165030402010500', 'hex');
  const hashedMessage = derWrap(0x04, hashBytes); // OCTET STRING
  const messageImprint = derWrap(0x30, Buffer.concat([sha256AlgId, hashedMessage]));
  const version = Buffer.from([0x02, 0x01, 0x01]); // INTEGER 1
  const certReq = Buffer.from([0x01, 0x01, 0xff]); // BOOLEAN TRUE (embed TSA cert for offline verify)
  return derWrap(0x30, Buffer.concat([version, messageImprint, certReq]));
}

/**
 * Read one ASN.1 DER TLV starting at `offset`.
 * Returns { tag, valueStart, valueEnd, nextOffset } or null if malformed.
 */
function readDerTlv(buf, offset) {
  if (!Buffer.isBuffer(buf) || offset >= buf.length) return null;
  const tag = buf[offset];
  let idx = offset + 1;
  if (idx >= buf.length) return null;

  const firstLenByte = buf[idx++];
  let length = 0;

  if ((firstLenByte & 0x80) === 0) {
    length = firstLenByte;
  } else {
    const numOctets = firstLenByte & 0x7f;
    if (numOctets === 0 || numOctets > 4 || idx + numOctets > buf.length) return null;
    for (let i = 0; i < numOctets; i++) {
      length = (length << 8) | buf[idx++];
    }
  }

  const valueStart = idx;
  const valueEnd = valueStart + length;
  if (valueEnd > buf.length) return null;

  return { tag, valueStart, valueEnd, nextOffset: valueEnd };
}

/**
 * Validate an RFC 3161 TimeStampResp DER buffer:
 *  1. Outer SEQUENCE (TimeStampResp)
 *  2. First element PKIStatusInfo SEQUENCE -> PKIStatus INTEGER (0=granted, 1=grantedWithMods)
 *  3. Second element TimeStampToken SEQUENCE (ContentInfo)
 *  4. Token bytes actually contain the requested 32-byte SHA-256 digest
 */
function validateTimeStampResp(buf, expectedHashBytes) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) {
    return { valid: false, reason: 'Empty or truncated TSA response' };
  }

  const outer = readDerTlv(buf, 0);
  if (!outer || outer.tag !== 0x30) {
    return { valid: false, reason: 'TSA response is not a valid ASN.1 DER SEQUENCE' };
  }

  const statusInfo = readDerTlv(buf, outer.valueStart);
  if (!statusInfo || statusInfo.tag !== 0x30) {
    return { valid: false, reason: 'Missing PKIStatusInfo in TSA response' };
  }

  const pkiStatusTlv = readDerTlv(buf, statusInfo.valueStart);
  if (!pkiStatusTlv || pkiStatusTlv.tag !== 0x02 || pkiStatusTlv.valueEnd <= pkiStatusTlv.valueStart) {
    return { valid: false, reason: 'Missing PKIStatus integer in TSA response' };
  }

  let pkiStatus = 0;
  for (let i = pkiStatusTlv.valueStart; i < pkiStatusTlv.valueEnd; i++) {
    pkiStatus = (pkiStatus << 8) | buf[i];
  }

  if (pkiStatus !== 0 && pkiStatus !== 1) {
    return {
      valid: false,
      pkiStatus,
      reason: `TSA rejected timestamp request (PKIStatus=${pkiStatus})`,
    };
  }

  const tokenTlv = readDerTlv(buf, statusInfo.nextOffset);
  if (!tokenTlv || tokenTlv.tag !== 0x30) {
    return {
      valid: false,
      pkiStatus,
      reason: 'TSA response granted status but omitted TimeStampToken',
    };
  }

  const tokenSlice = buf.subarray(tokenTlv.valueStart, tokenTlv.valueEnd);
  if (!tokenSlice.includes(expectedHashBytes)) {
    return {
      valid: false,
      pkiStatus,
      reason: 'TSA TimeStampToken does not contain the submitted SHA-256 digest',
    };
  }

  return { valid: true, pkiStatus };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Send a SHA-256 hex digest to an RFC 3161 TSA (default: https://freetsa.org/tsr).
 * Never throws; always returns an honest status object:
 *   { tsaStatus: 'verified'|'pending'|'failed', tokenBase64, tsaTime, tsaProvider, tsaError }
 *
 * @param {string} sha256Hash 64-character hex SHA-256 digest.
 * @param {{ url?: string, timeoutMs?: number }} [options]
 */
export async function getFreeTsaToken(sha256Hash, options = {}) {
  const tsaUrl = options.url || process.env.TSA_URL || DEFAULT_TSA_URL;
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;

  if (!sha256Hash || !SHA256_HEX_REGEX.test(String(sha256Hash))) {
    return {
      tsaStatus: 'failed',
      tokenBase64: null,
      tsaTime: null,
      tsaProvider: tsaUrl,
      tsaError: 'Invalid SHA-256 hex digest supplied to TSA helper',
    };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(tsaUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error(`Unsupported protocol: ${parsedUrl.protocol}`);
    }
  } catch (err) {
    return {
      tsaStatus: 'failed',
      tokenBase64: null,
      tsaTime: null,
      tsaProvider: tsaUrl,
      tsaError: `Invalid TSA URL: ${err.message}`,
    };
  }

  const hashBytes = Buffer.from(String(sha256Hash).toLowerCase(), 'hex');
  const reqBody = buildTimeStampReq(hashBytes);
  const transport = parsedUrl.protocol === 'https:' ? https : http;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = transport.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/timestamp-query',
          'Content-Length': reqBody.length,
          'User-Agent': 'Kahani-Evidence-Tracker',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);

          if (res.statusCode !== 200) {
            return finish({
              tsaStatus: 'failed',
              tokenBase64: null,
              tsaTime: null,
              tsaProvider: tsaUrl,
              tsaError: `TSA returned HTTP ${res.statusCode}`,
            });
          }

          const check = validateTimeStampResp(buf, hashBytes);
          if (!check.valid) {
            return finish({
              tsaStatus: 'failed',
              tokenBase64: null,
              tsaTime: null,
              tsaProvider: tsaUrl,
              tsaError: check.reason,
            });
          }

          return finish({
            tsaStatus: 'verified',
            tokenBase64: buf.toString('base64'),
            tsaTime: new Date().toISOString(),
            tsaProvider: tsaUrl,
            tsaPkiStatus: check.pkiStatus,
            tsaError: null,
          });
        });
      }
    );

    req.on('error', (err) => {
      const isTransient = TRANSIENT_NET_CODES.has(err.code);
      finish({
        tsaStatus: isTransient ? 'pending' : 'failed',
        tokenBase64: null,
        tsaTime: null,
        tsaProvider: tsaUrl,
        tsaError: `TSA network error: ${err.code || err.message}`,
      });
    });

    req.on('timeout', () => {
      req.destroy();
      finish({
        tsaStatus: 'pending',
        tokenBase64: null,
        tsaTime: null,
        tsaProvider: tsaUrl,
        tsaError: `TSA request timed out after ${timeoutMs}ms`,
      });
    });

    req.write(reqBody);
    req.end();
  });
}

/**
 * Request an RFC 3161 timestamp for an Evidence document's SHA-256 hash and
 * persist the honest status/metadata back to MongoDB.
 * Never throws; returns the TSA result object.
 */
export async function anchorEvidenceHash(evidenceDoc, options = {}) {
  const result = await getFreeTsaToken(evidenceDoc.sha256, options);

  try {
    evidenceDoc.tsaToken = result.tokenBase64;
    evidenceDoc.tsaTime = result.tsaTime;
    evidenceDoc.tsaStatus = result.tsaStatus;
    evidenceDoc.tsaProvider = result.tsaProvider;
    evidenceDoc.tsaError = result.tsaError;
    await evidenceDoc.save();

    if (result.tsaStatus === 'verified') {
      await appendCustodyEvent(evidenceDoc._id, {
        action: 'Trusted timestamp obtained from RFC 3161 TSA',
        actor: result.tsaProvider,
        actorRole: 'Court',
        details: `Verified RFC 3161 TSR (PKIStatus=${result.tsaPkiStatus}) anchored at ${result.tsaTime} for SHA-256: ${evidenceDoc.sha256}`,
      });
    }
  } catch (err) {
    console.warn('[TSA] Failed to persist evidence TSA metadata:', err.message);
  }

  return result;
}

/**
 * Request an RFC 3161 timestamp for the latest custody chain head (`entryHash`)
 * of an evidence item and persist it under `evidence.tsaChainHead`.
 * Designed to be reusable and non-fatal.
 */
export async function anchorChainHead(evidenceId, options = {}) {
  try {
    const latest = await CustodyEvent.findOne({ evidenceId }).sort({ seqNo: -1 }).lean();
    if (!latest) {
      return {
        tsaStatus: 'pending',
        tokenBase64: null,
        tsaTime: null,
        tsaProvider: options.url || process.env.TSA_URL || DEFAULT_TSA_URL,
        tsaError: 'No custody events found to anchor',
      };
    }

    const result = await getFreeTsaToken(latest.entryHash, options);

    await Evidence.updateOne(
      { _id: evidenceId },
      {
        $set: {
          tsaChainHead: {
            seqNo: latest.seqNo,
            entryHash: latest.entryHash,
            tsaToken: result.tokenBase64,
            tsaTime: result.tsaTime,
            tsaStatus: result.tsaStatus,
            tsaProvider: result.tsaProvider,
            tsaError: result.tsaError,
          },
        },
      }
    );

    return {
      seqNo: latest.seqNo,
      entryHash: latest.entryHash,
      ...result,
    };
  } catch (err) {
    console.warn('[TSA] Chain head anchor failed:', err.message);
    return {
      tsaStatus: 'failed',
      tokenBase64: null,
      tsaTime: null,
      tsaProvider: options.url || process.env.TSA_URL || DEFAULT_TSA_URL,
      tsaError: `Chain head anchor error: ${err.message}`,
    };
  }
}
