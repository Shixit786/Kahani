import { Router } from 'express';
import authRouter from './auth.js';
import casesRouter from './cases.js';
import evidenceRouter from './evidence.js';
import demoRouter from './demo.js';

import { handleCapture } from '../controllers/captureController.js';
import { getPublicVerify } from '../controllers/verifyController.js';
import { requireObjectIdParam } from '../lib/security.js';
import { requireAuth, requireRole } from '../lib/auth.js';

const router = Router();

// Public health check
router.get('/health', (_req, res) => res.json({ ok: true }));

// Authentication routes
router.use('/auth', authRouter);

// Resource routers (protected inside their respective routers)
router.use('/cases', casesRouter);
router.use('/evidence', evidenceRouter);
router.use('/demo', demoRouter);

// Sanitized public verification portal endpoint (NO auth required)
router.get('/verify/:id', requireObjectIdParam('id'), getPublicVerify);

// Chrome extension live capture (requires authenticated officer/submitter)
router.post('/capture', requireAuth, requireRole('investigating_officer', 'submitter'), handleCapture);

export default router;

