import { Router } from 'express';
import { listCases, createCase, getCase } from '../controllers/caseController.js';
import { uploadEvidence } from '../controllers/evidenceController.js';
import { requireObjectIdParam } from '../lib/security.js';

const router = Router();

// Cases
router.get('/', listCases);
router.post('/', createCase);
router.get('/:id', requireObjectIdParam('id'), getCase);

// Evidence (nested under a case)
router.post('/:id/evidence', requireObjectIdParam('id'), uploadEvidence);

export default router;
