import Evidence from '../models/Evidence.js';
import { appendCustodyEvent } from '../lib/integrity.js';
import { anchorChainHead } from '../lib/tsa.js';
import { deriveActor } from '../lib/auth.js';

// ---------------------------------------------------------------------------
// POST /api/evidence/:id/events
// Actor name and role come strictly from authenticated req.user.
// ---------------------------------------------------------------------------
export async function addCustodyEvent(req, res, next) {
  try {
    const evidence = await Evidence.findById(req.params.id).lean();
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const { action, details } = req.body || {};
    if (!action?.trim()) return res.status(400).json({ error: 'action is required' });

    const { actor, actorRole, userId, userRole } = deriveActor(req.user);
    const enrichedDetails = details
      ? `${String(details).trim()} | User: ${userId} (${userRole})`
      : `User: ${userId} (${userRole})`;

    const event = await appendCustodyEvent(evidence._id, {
      action: action.trim(),
      actor,
      actorRole,
      details: enrichedDetails,
    });

    // Non-blocking external RFC 3161 anchor of the new custody chain head hash
    void anchorChainHead(evidence._id).catch(() => {});

    res.status(201).json(event);
  } catch (err) {
    next(err);
  }
}
