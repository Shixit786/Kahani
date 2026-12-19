import { Router } from 'express';
import { getEvidence } from '../controllers/evidenceController.js';
import { addCustodyEvent } from '../controllers/custodyController.js';
import { verifyFile, verifyChain } from '../controllers/verifyController.js';
import { getCertificate } from '../controllers/certController.js';
import {
  getAnalysis,
  updateSenderMap,
  updateCorroboration,
  uploadCounterpartOrReexport,
  getLegalRequestDraft,
} from '../controllers/forensicsController.js';
import Evidence from '../models/Evidence.js';
import { anchorEvidenceHash, anchorChainHead } from '../lib/tsa.js';
import { requireObjectIdParam } from '../lib/security.js';
import { requireAuth, requireRole } from '../lib/auth.js';

const router = Router();

// All internal evidence endpoints require authentication; viewer role is read-only
router.use(requireAuth);

// Validate :id param on all evidence routes before any controller/multer runs
router.param('id', requireObjectIdParam('id'));

// Evidence detail
router.get('/:id', getEvidence);

// Custody events
router.post('/:id/events', requireRole('investigating_officer', 'submitter'), addCustodyEvent);

// Integrity checks
router.post('/:id/verify-file', requireRole('investigating_officer', 'submitter'), verifyFile);
router.get('/:id/verify-chain', verifyChain);

// Section 63 BSA certificate PDF
router.get('/:id/certificate', getCertificate);

// Phase 4: Forensics Analysis & Sender Map
router.get('/:id/analysis', getAnalysis);
router.post('/:id/sender-map', requireRole('investigating_officer', 'submitter'), updateSenderMap);

// Phase 5: Corroboration & Counterpart/Reexport Diff
router.post('/:id/corroboration/:item', requireRole('investigating_officer'), updateCorroboration);
router.post('/:id/counterpart', requireRole('investigating_officer', 'submitter'), uploadCounterpartOrReexport);
router.post('/:id/reexport', requireRole('investigating_officer', 'submitter'), uploadCounterpartOrReexport);
router.get('/:id/legal-request', getLegalRequestDraft);

// Phase 7: RFC 3161 TSR Token (honest status — never claims verified without a token)
router.get('/:id/tsr', async (req, res, next) => {
  try {
    const evidence = await Evidence.findById(req.params.id);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const honestStatus =
      evidence.tsaStatus === 'verified' && !evidence.tsaToken
        ? 'pending'
        : evidence.tsaStatus || 'pending';

    res.json({
      sha256: evidence.sha256,
      tsaToken: evidence.tsaToken || null,
      tsaTime: evidence.tsaTime || null,
      tsaStatus: honestStatus,
      tsaProvider: evidence.tsaProvider || null,
      tsaError:
        evidence.tsaStatus === 'verified' && !evidence.tsaToken
          ? 'Stored record lacks RFC 3161 token'
          : evidence.tsaError || null,
      tsaChainHead: evidence.tsaChainHead || null,
    });
  } catch (err) {
    next(err);
  }
});

// Retry / re-anchor RFC 3161 timestamp for evidence hash and latest custody chain head
router.post('/:id/tsa/retry', requireRole('investigating_officer', 'submitter'), async (req, res, next) => {
  try {
    const evidence = await Evidence.findById(req.params.id);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    await anchorEvidenceHash(evidence);
    const chainHeadResult = await anchorChainHead(evidence._id);

    res.json({
      sha256: evidence.sha256,
      tsaToken: evidence.tsaToken || null,
      tsaTime: evidence.tsaTime || null,
      tsaStatus: evidence.tsaStatus || 'pending',
      tsaProvider: evidence.tsaProvider || null,
      tsaError: evidence.tsaError || null,
      tsaChainHead: {
        seqNo: chainHeadResult.seqNo ?? null,
        entryHash: chainHeadResult.entryHash ?? null,
        tsaToken: chainHeadResult.tokenBase64 ?? null,
        tsaTime: chainHeadResult.tsaTime ?? null,
        tsaStatus: chainHeadResult.tsaStatus || 'pending',
        tsaProvider: chainHeadResult.tsaProvider ?? null,
        tsaError: chainHeadResult.tsaError ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
