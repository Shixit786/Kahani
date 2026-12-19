import { Router } from 'express';
import { tamper } from '../controllers/demoController.js';
import { requireObjectIdParam } from '../lib/security.js';

const router = Router();

// POST /api/demo/tamper/:evidenceId
// Only works when DEMO_MODE=true — mutates seqNo 2 without rehashing
router.post('/tamper/:evidenceId', requireObjectIdParam('evidenceId'), tamper);

export default router;
