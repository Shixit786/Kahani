import crypto from 'crypto';

// ---------------------------------------------------------------------------
// JWT Secret Management (no hardcoded production secrets)
// ---------------------------------------------------------------------------

let devEphemeralSecret = null;
let warnedMissingSecret = false;

export function getJwtSecret() {
  const configured = process.env.JWT_SECRET;
  if (configured && configured.trim().length >= 16) {
    return configured.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set (min 16 characters) in production.');
  }

  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      '[AUTH] JWT_SECRET not set (or <16 chars) — using an ephemeral dev-only secret. Tokens reset on restart.'
    );
  }
  return devEphemeralSecret;
}

// ---------------------------------------------------------------------------
// Password Hashing (Node built-in crypto.scryptSync + random salt)
// ---------------------------------------------------------------------------

const SCRYPT_KEY_LEN = 64;

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;

  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Lightweight HS256 JWT (Node built-in crypto)
// ---------------------------------------------------------------------------

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(base64, 'base64').toString('utf8');
}

/**
 * Sign a HS256 JWT token for an authenticated user.
 * @param {object} user
 * @param {{ expiresInSeconds?: number, secret?: string }} [options]
 */
export function signToken(user, options = {}) {
  const secret = options.secret || getJwtSecret();
  const expiresInSeconds = options.expiresInSeconds ?? 24 * 60 * 60; // 24h
  const nowSec = Math.floor(Date.now() / 1000);

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: String(user.id ?? user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      badgeOrOrg: user.badgeOrOrg || '',
      iat: nowSec,
      exp: nowSec + expiresInSeconds,
    })
  );

  const signingInput = `${header}.${payload}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(signingInput).digest()
  );
  return `${signingInput}.${sig}`;
}

/**
 * Verify a HS256 JWT token and return its decoded payload.
 * Throws Error on malformed, tampered, or expired tokens.
 */
export function verifyToken(token, options = {}) {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing token');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  try {
    header = JSON.parse(base64UrlDecode(headerB64));
  } catch {
    throw new Error('Invalid token header');
  }
  if (!header || header.alg !== 'HS256') {
    throw new Error('Unsupported token algorithm');
  }

  const secret = options.secret || getJwtSecret();
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest()
  );

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const actualBuf = Buffer.from(sigB64, 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error('Invalid token signature');
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    throw new Error('Invalid token payload');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }

  return payload;
}

// ---------------------------------------------------------------------------
// Role Mapping (User role -> CustodyEvent.actorRole enum)
// ---------------------------------------------------------------------------

/**
 * Maps authenticated user role to existing CustodyEvent actorRole enum
 * ('Party' | 'Lawyer' | 'Expert' | 'Court') for chain/PDF compatibility.
 */
export function mapUserRoleToCustodyRole(userRole) {
  if (userRole === 'investigating_officer') return 'Expert';
  return 'Party';
}

/**
 * Derive authoritative custody event actor metadata strictly from req.user,
 * ignoring any client-supplied actor/actorRole/uploadedBy fields.
 */
export function deriveActor(user) {
  if (!user || !user.name) {
    throw new Error('Authenticated user context is required for actor attribution');
  }
  return {
    actor: user.name,
    actorRole: mapUserRoleToCustodyRole(user.role),
    userId: String(user.id ?? user._id),
    userRole: user.role,
  };
}

// ---------------------------------------------------------------------------
// Express Middleware
// ---------------------------------------------------------------------------

/**
 * Extract and verify Bearer JWT from Authorization header.
 * Attaches req.user = { id, name, email, role, badgeOrOrg }.
 */
export function requireAuth(req, res, next) {
  const authHeader = req.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required (Bearer token missing)' });
  }

  const token = authHeader.slice(7).trim();
  try {
    const payload = verifyToken(token);
    req.user = {
      id: payload.sub,
      name: payload.name,
      email: payload.email,
      role: payload.role,
      badgeOrOrg: payload.badgeOrOrg || '',
    };
    next();
  } catch (err) {
    return res.status(401).json({ error: `Invalid or expired token: ${err.message}` });
  }
}

/**
 * Restrict route access to one or more authenticated user roles.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: requires role ${allowedRoles.join(' or ')}`,
      });
    }
    next();
  };
}
