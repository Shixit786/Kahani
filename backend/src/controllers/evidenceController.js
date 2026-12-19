import fs from 'fs';
import path from 'path';
import multer from 'multer';
import Case from '../models/Case.js';
import Evidence from '../models/Evidence.js';
import CustodyEvent from '../models/CustodyEvent.js';
import { sha256File, appendCustodyEvent } from '../lib/integrity.js';
import { anchorEvidenceHash, anchorChainHead } from '../lib/tsa.js';
import { isValidObjectId } from '../lib/security.js';
import { deriveActor } from '../lib/auth.js';
import { isZipFile, inspectWhatsAppZip } from '../lib/zipReader.js';
import { parseWhatsAppChat } from '../lib/whatsappParser.js';

// ---------------------------------------------------------------------------
// Multer — disk storage with dynamic destination
// ---------------------------------------------------------------------------

// We need caseId from the URL param before multer runs, so we configure
// the destination lazily inside diskStorage.
const storage = multer.diskStorage({
  destination(req, _file, cb) {
    const caseId = req.params.id; // set on the route as /cases/:id/evidence
    const dir = path.join(process.cwd(), 'uploads', caseId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, file, cb) {
    const ts = Date.now();
    // Sanitise original filename (replace spaces and special chars)
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${ts}-${safe}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
}).single('file');

// ---------------------------------------------------------------------------
// POST /api/cases/:id/evidence
// ---------------------------------------------------------------------------
export async function uploadEvidence(req, res, next) {
  // Validate caseId before multer touches the filesystem
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid case id format' });
  }

  // Run multer first
  uploadMiddleware(req, res, async (multerErr) => {
    if (multerErr) {
      if (multerErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File too large (max 50 MB)' });
      }
      return next(multerErr);
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded (field name must be "file")' });
    }

    const storagePath = req.file.path;

    try {
      // 1. Validate the parent case exists
      const parentCase = await Case.findById(req.params.id).lean();
      if (!parentCase) {
        fs.unlinkSync(storagePath);
        return res.status(404).json({ error: 'Case not found' });
      }

      // 2. Validate required fields (actor attribution comes strictly from req.user)
      const {
        clientSha256,
        deviceType,
        makeModel,
        serialNo,
        deviceId,
        notes,
        declarationAccepted,
      } = req.body;
      const { actor: actorName, actorRole, userId, userRole } = deriveActor(req.user);

      // Enforce BNS declaration
      const isDeclared = declarationAccepted === 'true' || declarationAccepted === true;
      if (!isDeclared) {
        fs.unlinkSync(storagePath);
        return res.status(400).json({
          error:
            'Declaration required: You must declare that this evidence is genuine under Bharatiya Sakshya Adhiniyam / BNS.',
        });
      }

      const validDeviceTypes = ['Computer', 'Mobile', 'Flash Drive', 'Cloud', 'Other'];
      if (!deviceType || !validDeviceTypes.includes(deviceType)) {
        fs.unlinkSync(storagePath);
        return res.status(400).json({
          error: `deviceType must be one of: ${validDeviceTypes.join(', ')}`,
        });
      }

      // Capture uploader IP and user agent
      const uploaderIp =
        req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
        req.socket?.remoteAddress ||
        '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      // 3. Compute server-side SHA-256 (streaming)
      const serverSha256 = await sha256File(storagePath);

      // 4. Hash mismatch guard
      if (clientSha256 && clientSha256.toLowerCase() !== serverSha256) {
        fs.unlinkSync(storagePath); // delete the corrupted/mismatched file
        return res.status(409).json({
          error: 'Hash mismatch during upload',
          clientSha256: clientSha256.toLowerCase(),
          serverSha256,
        });
      }

      // 4b. If uploading a WhatsApp .zip export, inspect safely in memory & hash attachments
      let chatEntryName = null;
      let attachments = [];
      let lineHashes = [];
      let senderMap = [];

      if (isZipFile(req.file.originalname, req.file.mimetype)) {
        let zipResult;
        try {
          const zipBuf = fs.readFileSync(storagePath);
          zipResult = inspectWhatsAppZip(zipBuf);
        } catch (zipErr) {
          fs.unlinkSync(storagePath);
          return res.status(400).json({ error: `Invalid or unsafe ZIP archive: ${zipErr.message}` });
        }

        chatEntryName = zipResult.chatFilename;
        attachments = zipResult.attachments;

        if (zipResult.chatText) {
          const parsed = parseWhatsAppChat(zipResult.chatText, new Date());
          lineHashes = parsed.messages.map((m) => ({
            lineIndex: m.lineIndex,
            hash: m.lineHash,
            raw: `${m.date}|${m.time}|${m.sender}|${m.text}`,
          }));
          senderMap = parsed.senders.map((s) => ({
            label: s.label,
            phoneNumber: s.phoneNumber || '',
            source: s.source,
            screenshotEvidenceId: null,
          }));
        }
      }

      // 5. Persist the Evidence document
      const evidence = await Evidence.create({
        caseId: parentCase._id,
        filename: req.file.originalname,
        sizeBytes: req.file.size,
        mimeType: req.file.mimetype,
        sha256: serverSha256,
        clientSha256: clientSha256 ? clientSha256.toLowerCase() : null,
        deviceType,
        makeModel: makeModel ?? '',
        serialNo: serialNo ?? '',
        deviceId: deviceId ?? '',
        notes: notes ?? '',
        uploadedBy: actorName,
        storagePath,
        declarationAccepted: true,
        uploaderIp,
        userAgent,
        chatEntryName,
        attachments,
        lineHashes,
        senderMap,
      });

      // 6. Append genesis custody event (append-only, single authorised path)
      const custodyDetails = `SHA-256: ${serverSha256} | User: ${userId} (${userRole}) | Declaration: Genuine evidence under BNS accepted | IP: ${uploaderIp} | Client: ${userAgent.slice(0, 80)}`;
      const custodyEvent = await appendCustodyEvent(evidence._id, {
        action: 'Evidence received & hash locked',
        actor: actorName,
        actorRole,
        details: custodyDetails,
      });

      // 7. Request real RFC 3161 timestamp (non-fatal: saves pending/failed if TSA is unreachable)
      const tsaResult = await anchorEvidenceHash(evidence);
      // Fire-and-forget chain-head anchor so upload response is not delayed further
      void anchorChainHead(evidence._id).catch(() => {});

      res.status(201).json({
        evidence,
        lockedAtIST: custodyEvent.timestampIST,
        tsa: {
          tsaStatus: tsaResult.tsaStatus,
          tsaTime: tsaResult.tsaTime,
          tsaProvider: tsaResult.tsaProvider,
          tsaError: tsaResult.tsaError,
        },
      });
    } catch (err) {
      // Clean up uploaded file on any unexpected error
      if (fs.existsSync(storagePath)) fs.unlinkSync(storagePath);
      next(err);
    }
  });
}

// ---------------------------------------------------------------------------
// GET /api/evidence/:id
// ---------------------------------------------------------------------------
export async function getEvidence(req, res, next) {
  try {
    const evidence = await Evidence.findById(req.params.id).lean();
    if (!evidence) return res.status(404).json({ error: 'Evidence not found' });

    const custodyChain = await CustodyEvent.find({ evidenceId: evidence._id })
      .sort({ seqNo: 1 })
      .lean();

    res.json({ evidence, custodyChain });
  } catch (err) {
    next(err);
  }
}
