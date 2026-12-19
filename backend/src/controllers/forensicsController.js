import fs from 'fs';
import path from 'path';
import multer from 'multer';
import Evidence from '../models/Evidence.js';
import Case from '../models/Case.js';
import { parseWhatsAppChat } from '../lib/whatsappParser.js';
import { computeChatDiff } from '../lib/chatDiff.js';
import { appendCustodyEvent, sha256File, nowIST } from '../lib/integrity.js';
import { deriveActor } from '../lib/auth.js';
import { isZipFile, inspectWhatsAppZip } from '../lib/zipReader.js';

// Multer storage for linked counterpart / re-export uploads
const linkedStorage = multer.diskStorage({
  destination(req, _file, cb) {
    const parentId = req.params.id;
    const dir = path.join(process.cwd(), 'uploads', 'linked', parentId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, file, cb) {
    const ts = Date.now();
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${ts}-${safe}`);
  },
});

export const linkedUploadMiddleware = multer({
  storage: linkedStorage,
  limits: { fileSize: 50 * 1024 * 1024 },
}).single('file');

/**
 * Recomputes Trust Level strictly based on independent corroboration
 * - LOW: file alone (regardless of format quality)
 * - MEDIUM: counterpartMatch OR freshReexport OR telecomKyc is done
 * - HIGH: >= 2 independent items done AND expertCertificate is done
 */
function calculateTrustLevel(corroborationMap) {
  if (!corroborationMap) return 'LOW';

  const getStatus = (key) => {
    if (corroborationMap instanceof Map) {
      return corroborationMap.get(key)?.status;
    }
    return corroborationMap[key]?.status;
  };

  const counterpartDone = getStatus('counterpartMatch') === 'done';
  const reexportDone = getStatus('freshReexport') === 'done';
  const telecomKycDone = getStatus('telecomKyc') === 'done';
  const cdrDone = getStatus('cdrLocation') === 'done';
  const deviceDone = getStatus('deviceForensics') === 'done';
  const senderNumberDone = getStatus('senderNumberRecorded') === 'done';
  const expertCertDone = getStatus('expertCertificate') === 'done';

  const independentDoneCount = [
    counterpartDone,
    reexportDone,
    telecomKycDone,
    cdrDone,
    deviceDone,
    senderNumberDone,
  ].filter(Boolean).length;

  if (independentDoneCount >= 2 && expertCertDone) {
    return 'HIGH';
  }

  if (counterpartDone || reexportDone || telecomKycDone || cdrDone || deviceDone) {
    return 'MEDIUM';
  }

  return 'LOW';
}

// ---------------------------------------------------------------------------
// GET /api/evidence/:id/analysis
// ---------------------------------------------------------------------------
export async function getAnalysis(req, res, next) {
  try {
    const evidence = await Evidence.findById(req.params.id);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    let rawText = '';
    if (fs.existsSync(evidence.storagePath)) {
      if (isZipFile(evidence.filename, evidence.mimeType)) {
        const zipResult = inspectWhatsAppZip(fs.readFileSync(evidence.storagePath));
        rawText = zipResult.chatText || '';
      } else {
        rawText = fs.readFileSync(evidence.storagePath, 'utf8');
      }
    }

    const analysis = parseWhatsAppChat(rawText, evidence.createdAt);

    // Save lineHashes and discovered senders if not already populated
    if ((!evidence.lineHashes || evidence.lineHashes.length === 0) && analysis.messages.length > 0) {
      evidence.lineHashes = analysis.messages.map((m) => ({
        lineIndex: m.lineIndex,
        hash: m.lineHash,
        raw: `${m.date}|${m.time}|${m.sender}|${m.text}`,
      }));
    }

    if ((!evidence.senderMap || evidence.senderMap.length === 0) && analysis.senders.length > 0) {
      evidence.senderMap = analysis.senders.map((s) => ({
        label: s.label,
        phoneNumber: s.phoneNumber || '',
        source: s.source,
        screenshotEvidenceId: null,
      }));
      await evidence.save();
    }

    // Merge custom mapped phone numbers into analysis.senders
    if (evidence.senderMap && evidence.senderMap.length > 0) {
      const customMap = new Map(evidence.senderMap.map((s) => [s.label, s.phoneNumber]));
      analysis.senders = analysis.senders.map((s) => ({
        ...s,
        phoneNumber: customMap.get(s.label) || s.phoneNumber,
      }));
    }

    const trustLevel = calculateTrustLevel(evidence.corroboration);
    if (evidence.trustLevel !== trustLevel) {
      evidence.trustLevel = trustLevel;
      await evidence.save();
    }

    res.json({
      ...analysis,
      trustLevel,
      corroboration: evidence.corroboration,
      senderMap: evidence.senderMap,
      chatEntryName: evidence.chatEntryName || null,
      attachments: evidence.attachments || [],
    });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/evidence/:id/sender-map
// ---------------------------------------------------------------------------
export async function updateSenderMap(req, res, next) {
  try {
    const { label, phoneNumber, source, screenshotEvidenceId, actor } = req.body;
    if (!label) return res.status(400).json({ error: 'Sender label is required' });

    const evidence = await Evidence.findById(req.params.id);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const existingIdx = evidence.senderMap.findIndex((s) => s.label === label);
    if (existingIdx !== -1) {
      evidence.senderMap[existingIdx].phoneNumber = phoneNumber ?? evidence.senderMap[existingIdx].phoneNumber;
      evidence.senderMap[existingIdx].source = source ?? 'user-entered';
      if (screenshotEvidenceId) evidence.senderMap[existingIdx].screenshotEvidenceId = screenshotEvidenceId;
    } else {
      evidence.senderMap.push({
        label,
        phoneNumber: phoneNumber || '',
        source: source || 'user-entered',
        screenshotEvidenceId: screenshotEvidenceId || null,
      });
    }

    // Append custody event attributed strictly to authenticated user
    const { actor: authActor, actorRole: authRole } = deriveActor(req.user);
    await appendCustodyEvent(evidence._id, {
      action: 'Sender identity corroborated',
      actor: authActor,
      actorRole: authRole,
      details: `Sender label "${label}" associated with phone number: ${phoneNumber || 'Pending'}`,
    });

    await evidence.save();
    res.json({ success: true, senderMap: evidence.senderMap });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/evidence/:id/corroboration/:item
// ---------------------------------------------------------------------------
export async function updateCorroboration(req, res, next) {
  try {
    const { item } = req.params;
    const { status, by, note } = req.body;

    const validItems = [
      'senderNumberRecorded',
      'counterpartMatch',
      'freshReexport',
      'telecomKyc',
      'cdrLocation',
      'deviceForensics',
      'expertCertificate',
    ];

    if (!validItems.includes(item)) {
      return res.status(400).json({ error: `Invalid item. Must be one of: ${validItems.join(', ')}` });
    }

    const evidence = await Evidence.findById(req.params.id);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const { actor: authActor, actorRole: authRole } = deriveActor(req.user);
    const currentItem = evidence.corroboration.get(item) || {};
    const updated = {
      status: status || currentItem.status || 'pending',
      by: authActor,
      at: nowIST(),
      note: note || currentItem.note || '',
    };

    evidence.corroboration.set(item, updated);
    evidence.trustLevel = calculateTrustLevel(evidence.corroboration);

    // Append custody event attributed strictly to authenticated user
    await appendCustodyEvent(evidence._id, {
      action: `Corroboration step: ${item}`,
      actor: authActor,
      actorRole: authRole,
      details: `Status marked "${updated.status}" | Note: ${updated.note}`,
    });

    await evidence.save();
    res.json({ success: true, corroboration: evidence.corroboration, trustLevel: evidence.trustLevel });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/evidence/:id/counterpart or reexport
// ---------------------------------------------------------------------------
export async function uploadCounterpartOrReexport(req, res, next) {
  linkedUploadMiddleware(req, res, async (err) => {
    if (err) return next(err);
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    try {
      const parentEvidence = await Evidence.findById(req.params.id);
      if (!parentEvidence) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: 'Parent evidence not found' });
      }

      const isCounterpart = req.path.includes('counterpart');
      const linkedType = isCounterpart ? 'counterpart' : 'reexport';
      const { actor: uploadedBy, actorRole } = deriveActor(req.user);
      const witness = req.body.witness || '';

      const serverSha256 = await sha256File(req.file.path);

      // Create linked Evidence
      const linkedEvidence = await Evidence.create({
        caseId: parentEvidence.caseId,
        filename: req.file.originalname,
        sizeBytes: req.file.size,
        mimeType: req.file.mimetype,
        sha256: serverSha256,
        clientSha256: req.body.clientSha256 || serverSha256,
        deviceType: parentEvidence.deviceType,
        makeModel: req.body.makeModel || parentEvidence.makeModel,
        serialNo: '',
        deviceId: '',
        notes: `Linked as ${linkedType}. Witness: ${witness}`,
        uploadedBy,
        storagePath: req.file.path,
        declarationAccepted: true,
        linkedType,
        parentEvidenceId: parentEvidence._id,
      });

      // Append custody event attributed strictly to authenticated user
      await appendCustodyEvent(parentEvidence._id, {
        action: `${linkedType === 'counterpart' ? 'Counterpart' : 'Fresh re-export'} evidence submitted`,
        actor: uploadedBy,
        actorRole,
        details: `Linked evidence ID: ${linkedEvidence._id} (SHA-256: ${serverSha256}). Witness: ${witness}`,
      });

      // Mark corroboration item done on parent
      const corroborationKey = isCounterpart ? 'counterpartMatch' : 'freshReexport';
      parentEvidence.corroboration.set(corroborationKey, {
        status: 'done',
        by: uploadedBy,
        at: nowIST(),
        note: `Verified against file ${req.file.originalname}`,
      });
      parentEvidence.trustLevel = calculateTrustLevel(parentEvidence.corroboration);
      await parentEvidence.save();

      // Parse both and compute diff
      const origContent = fs.readFileSync(parentEvidence.storagePath, 'utf8');
      const cpContent = fs.readFileSync(req.file.path, 'utf8');

      const origAnalysis = parseWhatsAppChat(origContent, parentEvidence.createdAt);
      const cpAnalysis = parseWhatsAppChat(cpContent, linkedEvidence.createdAt);

      const diff = computeChatDiff(origAnalysis.messages, cpAnalysis.messages);
      const comparedAt = nowIST();

      // Persist latest diff result so page reloads retain comparison
      parentEvidence.counterpartDiff = {
        comparedAt,
        kind: linkedType,
        counterpartEvidenceId: linkedEvidence._id,
        counterpartFilename: req.file.originalname,
        summary: diff.summary,
        aligned: diff.aligned,
      };
      await parentEvidence.save();

      res.status(201).json({
        evidence: linkedEvidence,
        diff,
        counterpartDiff: parentEvidence.counterpartDiff,
        trustLevel: parentEvidence.trustLevel,
      });
    } catch (e) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      next(e);
    }
  });
}

// ---------------------------------------------------------------------------
// GET /api/evidence/:id/legal-request?type=kyc|cdr
// ---------------------------------------------------------------------------
export async function getLegalRequestDraft(req, res, next) {
  try {
    const { type } = req.query;
    const evidence = await Evidence.findById(req.params.id);
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const parentCase = await Case.findById(evidence.caseId);
    const caseTitle = parentCase ? parentCase.title : 'Criminal Investigation';

    // Extract sender phone numbers
    const numbers = (evidence.senderMap || [])
      .map((s) => s.phoneNumber)
      .filter(Boolean);

    const formattedNumbers = numbers.length > 0 ? numbers.join(', ') : '[PHONE NUMBERS PENDING IDENTIFICATION]';

    let draftText = '';

    if (type === 'cdr') {
      draftText = `DRAFT APPLICATION / REQUEST TO INVESTIGATING OFFICER OR COURT
TO ISSUE A NOTICE UNDER SECTION 94 BNSS, 2023 (formerly Section 91 CrPC)

TO: THE INVESTIGATING OFFICER / OFFICER-IN-CHARGE / HON'BLE COURT
[FOR ISSUANCE TO TELECOM SERVICE PROVIDER NODAL OFFICER — JIO / AIRTEL / VI]

SUBJECT: Request to issue Section 94 BNSS notice for Call Detail Records (CDR) & Tower Location Logs
REFERENCE: In the matter of: "${caseTitle}"
EVIDENCE SEAL: SHA-256 [${evidence.sha256}]
DATE OF DRAFT: ${nowIST()}

Sir/Madam,

Private parties cannot directly issue a notice under Section 94 of the Bharatiya Nagarik Suraksha Sanhita (BNSS), 2023. The applicant respectfully requests the Investigating Officer / Hon'ble Court, if deemed necessary for investigation and corroboration under Section 63 of Bharatiya Sakshya Adhiniyam (BSA), 2023, to issue an appropriate notice/order directing the concerned Telecom Service Provider to preserve and furnish certified Call Detail Records (CDR), Cell ID / Tower Location Logs, and IPDR for:

Target Mobile Number(s): ${formattedNumbers}
Requested Time Window: 24 hours prior and post incident timestamp
Complainant / Party: ${parentCase?.partyName || 'Complainant'}

Kindly direct that the furnished electronic records be accompanied by a certificate under Section 63(4) BSA, 2023.

NOTE: Draft application/request only — must be reviewed by counsel and issued exclusively by a Court or competent police officer under due legal process.
`;
    } else {
      draftText = `DRAFT APPLICATION / REQUEST TO INVESTIGATING OFFICER OR COURT
TO ISSUE A NOTICE UNDER SECTION 94 BNSS, 2023 (CAF / SUBSCRIBER KYC)

TO: THE INVESTIGATING OFFICER / OFFICER-IN-CHARGE / HON'BLE COURT
[FOR ISSUANCE TO TELECOM SERVICE PROVIDER NODAL OFFICER — JIO / AIRTEL / VI]

SUBJECT: Request to issue Section 94 BNSS notice for Customer Acquisition Form (CAF) & KYC Records
REFERENCE: Case Matter: "${caseTitle}"
PRIMARY EVIDENCE CHECKSUM: ${evidence.sha256}
DATE OF DRAFT: ${nowIST()}

Sir/Madam,

Private parties cannot directly issue a notice under Section 94 of the Bharatiya Nagarik Suraksha Sanhita (BNSS), 2023. The applicant respectfully requests the Investigating Officer / Hon'ble Court to consider issuing a formal Section 94 BNSS notice/order directing the concerned Telecom Service Provider to preserve and furnish certified copies of the Customer Acquisition Form (CAF), verified KYC documents, and SIM activation records for:

Mobile MSISDN(s): ${formattedNumbers}

These records are requested for independent corroboration of electronic evidence pursuant to Section 63 of Bharatiya Sakshya Adhiniyam (BSA), 2023.

NOTE: Draft application/request only — must be reviewed by counsel and issued exclusively by a Court or competent police officer under due legal process.
`;
    }

    res.type('text/plain').send(draftText);
  } catch (err) {
    next(err);
  }
}
