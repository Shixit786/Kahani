import { Router } from 'express';
import { tamper } from '../controllers/demoController.js';
import { requireObjectIdParam } from '../lib/security.js';
import { requireAuth, requireRole } from '../lib/auth.js';

const router = Router();

// POST /api/demo/tamper/:evidenceId
// Only works when DEMO_MODE=true, non-production, and investigating_officer role
router.post(
  '/tamper/:evidenceId',
  requireAuth,
  requireRole('investigating_officer'),
  requireObjectIdParam('evidenceId'),
  tamper
);

export default router;
