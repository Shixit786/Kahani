import User, { toPublicUser } from '../models/User.js';
import { hashPassword, verifyPassword, signToken } from '../lib/auth.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------------------
// POST /api/auth/register
// Self-registration always assigns role='submitter' (ignores body.role).
// ---------------------------------------------------------------------------
export async function register(req, res, next) {
  try {
    const { name, email, password, badgeOrOrg } = req.body || {};

    if (!name?.trim()) {
      return res.status(400).json({ error: 'name is required' });
    }
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ error: 'A valid email is required' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      role: 'submitter', // NEVER allow self-registering as investigating_officer
      badgeOrOrg: typeof badgeOrOrg === 'string' ? badgeOrOrg.trim() : '',
    });

    const publicUser = toPublicUser(user);
    const token = signToken(publicUser);

    res.status(201).json({ token, user: publicUser });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    next(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/auth/login
// ---------------------------------------------------------------------------
export async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!normalizedEmail || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash').lean();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const publicUser = toPublicUser(user);
    const token = signToken(publicUser);

    res.json({ token, user: publicUser });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// GET /api/auth/me
// ---------------------------------------------------------------------------
export async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user.id).lean();
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
}
