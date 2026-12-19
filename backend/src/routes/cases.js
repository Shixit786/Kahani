import { Router } from 'express';
import { listCases, createCase, getCase } from '../controllers/caseController.js';
import { uploadEvidence } from '../controllers/evidenceController.js';
import { requireObjectIdParam } from '../lib/security.js';
import { requireAuth, requireRole } from '../lib/auth.js';

const router = Router();

// All case endpoints require authentication; viewer role is read-only
router.use(requireAuth);

// Cases
router.get('/', listCases);
router.post('/', requireRole('investigating_officer', 'submitter'), createCase);
router.get('/:id', requireObjectIdParam('id'), getCase);

// Evidence (nested under a case)
router.post(
  '/:id/evidence',
  requireRole('investigating_officer', 'submitter'),
  requireObjectIdParam('id'),
  uploadEvidence
);

export default router;
