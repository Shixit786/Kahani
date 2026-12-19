import mongoose from 'mongoose';

const OBJECT_ID_HEX_REGEX = /^[a-fA-F0-9]{24}$/;

// ---------------------------------------------------------------------------
// ObjectId Validation
// ---------------------------------------------------------------------------

/**
 * Strictly validate a MongoDB ObjectId string.
 * Rejects non-24-hex strings that Mongoose's lenient isValid() might accept.
 */
export function isValidObjectId(id) {
  if (!id || typeof id !== 'string') return false;
  return OBJECT_ID_HEX_REGEX.test(id) && mongoose.Types.ObjectId.isValid(id);
}

/**
 * Express middleware factory returning HTTP 400 for invalid ObjectId route params.
 */
export function requireObjectIdParam(paramName = 'id') {
  return (req, res, next) => {
    const val = req.params?.[paramName];
    if (!isValidObjectId(val)) {
      return res.status(400).json({ error: `Invalid ${paramName} format` });
    }
    next();
  };
}

// ---------------------------------------------------------------------------
// CORS Allowlist Helpers
// ---------------------------------------------------------------------------

/**
 * Parse allowed browser origins from env (ALLOWED_ORIGINS comma-separated,
 * falling back to FRONTEND_URL + standard Vite local dev origins).
 */
export function getAllowedOrigins(env = process.env) {
  if (env.ALLOWED_ORIGINS && env.ALLOWED_ORIGINS.trim()) {
    return env.ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean);
  }

  const defaults = new Set([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
  if (env.FRONTEND_URL && env.FRONTEND_URL.trim()) {
    defaults.add(env.FRONTEND_URL.trim().replace(/\/+$/, ''));
  }
  return Array.from(defaults);
}

/**
 * Return true if the request Origin should be allowed by CORS.
 * Allows missing Origin (non-browser clients), explicit allowlist entries,
 * and chrome-extension:// origins (unless ALLOW_EXTENSION_ORIGINS === 'false').
 */
export function isOriginAllowed(origin, allowedOrigins = getAllowedOrigins(), env = process.env) {
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, '');
  if (allowedOrigins.includes(normalized)) return true;
  if (
    env.ALLOW_EXTENSION_ORIGINS !== 'false' &&
    normalized.startsWith('chrome-extension://')
  ) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Public Verification Projection (strips storagePath, IP, UA, internal metadata)
// ---------------------------------------------------------------------------

/**
 * Project an Evidence document + optional Case/chain/TSA data into a safe,
 * unauthenticated public verification payload.
 */
export function buildPublicVerifyPayload(evidence, { caseDoc = null, chainResult = null, eventCount = 0 } = {}) {
  const hasRealTsa = evidence.tsaStatus === 'verified' && Boolean(evidence.tsaToken);
  const honestTsaStatus =
    evidence.tsaStatus === 'verified' && !evidence.tsaToken
      ? 'pending'
      : evidence.tsaStatus || 'pending';

  return {
    evidence: {
      _id: evidence._id,
      caseId: evidence.caseId,
      caseTitle: caseDoc?.title || null,
      filename: evidence.filename,
      sizeBytes: evidence.sizeBytes,
      mimeType: evidence.mimeType,
      sha256: evidence.sha256,
      deviceType: evidence.deviceType,
      trustLevel: evidence.trustLevel || 'LOW',
      createdAt: evidence.createdAt,
    },
    chain: chainResult
      ? {
          ok: Boolean(chainResult.ok),
          brokenAt: chainResult.brokenAt ?? null,
          reason: chainResult.reason ?? null,
          eventCount,
        }
      : {
          ok: true,
          brokenAt: null,
          reason: null,
          eventCount,
        },
    tsa: {
      sha256: evidence.sha256,
      tsaStatus: honestTsaStatus,
      tsaTime: hasRealTsa ? evidence.tsaTime || null : null,
      tsaProvider: evidence.tsaProvider || null,
      hasToken: Boolean(evidence.tsaToken),
      tsaToken: evidence.tsaToken || null,
      tsaError:
        evidence.tsaStatus === 'verified' && !evidence.tsaToken
          ? 'Stored record lacks RFC 3161 token'
          : evidence.tsaError || null,
    },
  };
}

// ---------------------------------------------------------------------------
// WinAnsi Sanitizer for pdf-lib StandardFonts (Helvetica)
// ---------------------------------------------------------------------------

/**
 * Convert arbitrary Unicode text into a string guaranteed to encode cleanly
 * under pdf-lib's Helvetica WinAnsiEncoding without throwing.
 */
export function toWinAnsiSafe(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}
