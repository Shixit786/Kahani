# Kahani (कहानी) — Electronic Evidence Integrity & Custody Tracker

> **PS-11 Problem Statement**: In Indian legal proceedings under the Bharatiya Sakshya Adhiniyam (BSA), 2023, digital evidence such as WhatsApp chat exports, call recordings, and CCTV clips are routinely contested for authenticity and chain of custody gaps. Kahani creates a tamper-evident cryptographic bridge from submission to courtroom presentation with draft Section 63(4)(c) BSA certification, independent verification, and honest forensic framing.

---

## Key Features

1. **Client & Server Dual Hashing (SHA-256)**:
   - In-browser hashing (`crypto.subtle`) prior to upload.
   - Streaming server-side SHA-256 verification with `409` conflict guard against transit tampering.
   - Statutory BNS declaration enforcement on upload.

2. **WhatsApp `.zip` Export Support (Safe In-Memory Inspection)**:
   - Accepts both `.txt` and `.zip` WhatsApp exports.
   - Validates paths against **zip-slip / path traversal** (`../`, absolute paths, null bytes) and enforces entry count / uncompressed size limits against zip bombs — never blindly extracts untrusted paths to disk.
   - Parses the chat `.txt` inside the archive and records an individual SHA-256 hash, size, and MIME type for each media attachment (images, `.opus` voice notes, PDFs, videos) in `evidence.attachments[]`.

3. **Tamper-Evident Hash Chain (Chain of Custody)**:
   - Append-only cryptographic ledger (`entryHash = SHA256(canonical(evidenceId, seqNo, action, actor, actorRole, details, timestampIST, prevHash))`).
   - Genesis block anchored with 64 zero hex chars.
   - Live audit endpoint (`GET /api/evidence/:id/verify-chain`) pinpoints the exact compromised block.

4. **JWT Authentication, RBAC & Real Actor Attribution**:
   - Built-in Node `crypto` password hashing (`scryptSync` + per-user random salt + `timingSafeEqual`) and HS256 JWT tokens (`24h`).
   - Roles: `investigating_officer` (full read/write + corroboration + non-prod demo tamper), `submitter` (upload/capture/append custody events), `viewer` (read-only).
   - Custody actors are always derived from the authenticated `req.user` (client-supplied `actor`/`actorRole`/`uploadedBy` are ignored).
   - Self-registration (`POST /api/auth/register`) always assigns `submitter`.

5. **Section 63(4)(c) BSA 2023 Draft Certificate PDF**:
   - Generated with `pdf-lib` and `DRAFT` watermark; requires review and signature in **Part A** (party/custodian) and **Part B** (expert/examining authority).
   - WinAnsi-safe text sanitization prevents encoding crashes on Devanagari/emoji/smart quotes.
   - Embeds a QR code pointing to the public verification portal (`/verify/:id`) and shows honest RFC 3161 TSA status.

6. **Forensic WhatsApp Chat Parser & Red Flags**:
   - Handles Android hyphen style, iOS bracketed `[date, time]` (with optional seconds and ` - `), and WhatsApp Web bracketed `[time, date]` formats; supports 12h/24h times, `DD/MM`/`MM/DD` locale detection (`DMY`, `MDY`, `MIXED`, `AMBIGUOUS`), and bare encryption headers.
   - Normalizes legitimate `\u202F` / `\u00A0` inside timestamps (no false-positive tamper flag) while flagging genuinely suspicious invisible/bidi override chars (`\u200B`, `\u200C`, `\u200E`, `\u200F`, `\u202A`–`\u202E`, `\u2066`–`\u2069`, `\uFEFF`) at **`HIGH`** severity and `U+2060` (Word Joiner) separately at **`LOW`** informational severity.

7. **Sender-Aware LCS Chat Diff Engine (Persisted)**:
   - Token-level Longest Common Subsequence (LCS) diff with prefix/suffix trimming and a `40,000`-cell memory guard.
   - Matches messages using `lineHash`, normalized `date + time + sender`, and exact-text fallback to avoid cross-sender collisions.
   - Persists latest comparison in `evidence.counterpartDiff` so page reloads retain diff results.

8. **Independent Corroboration, Trust Scoring & Section 94 BNSS Draft Applications**:
   - **LOW**: File alone. **MEDIUM**: Independent match/re-export/telecom/CDR/device corroboration. **HIGH**: ≥2 independent items + signed expert certificate.
   - Generates **draft applications/requests to the Investigating Officer or Court** asking them to issue a **Section 94 BNSS** notice for telecom KYC (CAF) or CDR/tower records. Private parties cannot issue Section 94 BNSS notices directly.

9. **Real RFC 3161 Trusted Timestamping (FreeTSA)**:
   - Calls `https://freetsa.org/tsr` (configurable via `TSA_URL` / `TSA_TIMEOUT_MS`) with `certReq = TRUE` and validates ASN.1 DER `TimeStampResp`, `PKIStatus`, and embedded SHA-256 digest.
   - Non-fatal fallback: records `pending` (timeout/offline) or `failed` (HTTP/DER error) with `tsaError`; supports `POST /api/evidence/:id/tsa/retry` and custody chain-head anchoring (`tsaChainHead`).

10. **Public Trustless Verification Portal (`/verify/:id`)**:
    - Works **without login** via sanitized `GET /api/verify/:id` (strips `storagePath`, IP, `userAgent`, and internal metadata).
    - Zero-knowledge browser SHA-256 check plus offline CLI commands (`certutil -hashfile` / `sha256sum`).

11. **Kahani Capture — Manifest V3 Chrome Extension**:
    - Authenticated (`POST /api/auth/login`, `chrome.storage.local`) live WhatsApp Web capture with tab screenshot and XSS-safe DOM rendering.
    - **Scope:** Browser DOM scraping is **corroboration-grade preservation, not primary forensic acquisition**.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript 5, Vite 5, TailwindCSS v3, React Router v6, Lucide Icons, Axios, `react-hot-toast` |
| **Backend** | Node.js ≥18 (ES Modules), Express 4, Mongoose 8, Multer, `pdf-lib`, `qrcode`, built-in `crypto` & `zlib` |
| **Extension** | Chrome Manifest V3, Web Crypto API, Chrome Scripting / Tabs / Storage APIs |
| **Database** | MongoDB |
| **Fonts** | Montserrat (UI), Playfair Display Italic (accents), JetBrains Mono (hashes) |
| **Tests** | Node built-in `node --test` + `node:assert/strict` (zero extra deps, offline-safe) |

---

## Environment Variables (`backend/.env` — names only)

- `PORT` (default `5050`)
- `MONGODB_URI` (MongoDB connection string)
- `FRONTEND_URL` (default `http://localhost:5173`, used for QR URLs)
- `ALLOWED_ORIGINS` (comma-separated CORS allowlist; defaults to `http://localhost:5173,http://127.0.0.1:5173`)
- `ALLOW_EXTENSION_ORIGINS` (optional; set `false` to disable `chrome-extension://` CORS)
- `JWT_SECRET` (required in production, min 16 chars; ephemeral random dev-only secret if unset locally)
- `DEMO_MODE` (`true` enables `POST /api/demo/tamper/:evidenceId` in non-production only)
- `TSA_URL` (optional; defaults to `https://freetsa.org/tsr`)
- `TSA_TIMEOUT_MS` (optional; defaults to `9000`)
- `SEED_OFFICER_PASSWORD` / `SEED_VIEWER_PASSWORD` (optional dev overrides for `npm run seed` accounts)

---

## Running Locally

### 1. Backend
```bash
cd backend
npm install
npm run seed   # Seeds Meena case (with persisted counterpart diff) + dev demo users
npm run dev    # http://localhost:5050
```

Default seeded local dev accounts (override passwords via env vars above):
- `officer@kahani.local` — role: `investigating_officer` (read/write)
- `viewer@kahani.local` — role: `viewer` (read-only)

### 2. Frontend
```bash
cd frontend
npm install
npm run dev    # http://localhost:5173 (proxies /api -> 5050)
```

### 3. Automated Tests & Checks
```bash
cd backend && npm test          # Runs node --test (offline, no MongoDB required)
cd frontend && npx tsc --noEmit # TypeScript check
```

### 4. Chrome Extension
1. Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, select `d:\Kahani\extension`.
2. Open WhatsApp Web (`https://web.whatsapp.com`), click **Kahani Capture**, sign in with your Kahani account, select a case, and capture.

---

## API Routes Reference

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Health check |
| `GET` | `/api/verify/:id` | Public | Sanitized public verification (no `storagePath`/IP/UA) |
| `POST` | `/api/auth/register` | Public | Register (`role` forced to `submitter`) |
| `POST` | `/api/auth/login` | Public | Sign in, returns `{ token, user }` |
| `GET` | `/api/auth/me` | Auth | Current authenticated user profile |
| `GET` | `/api/cases` | Auth | List cases with evidence counts |
| `POST` | `/api/cases` | Officer/Submitter | Create case |
| `GET` | `/api/cases/:id` | Auth | Case details + evidence list |
| `POST` | `/api/cases/:id/evidence` | Officer/Submitter | Upload evidence (`.txt`, media, or `.zip`) with dual SHA-256 + FreeTSA anchor |
| `GET` | `/api/evidence/:id` | Auth | Evidence record + custody chain + persisted `counterpartDiff` |
| `POST` | `/api/evidence/:id/events` | Officer/Submitter | Append custody event (actor derived from JWT) |
| `POST` | `/api/evidence/:id/verify-file` | Officer/Submitter | Re-hash uploaded file & append custody event |
| `GET` | `/api/evidence/:id/verify-chain` | Auth | Audit custody hash chain |
| `GET` | `/api/evidence/:id/certificate` | Auth | Stream draft Section 63(4)(c) BSA PDF |
| `GET` | `/api/evidence/:id/analysis` | Auth | WhatsApp parser output, red flags, attachments, trust score |
| `POST` | `/api/evidence/:id/sender-map` | Officer/Submitter | Map sender label to phone number |
| `POST` | `/api/evidence/:id/corroboration/:item` | Officer | Update corroboration checklist & recompute trust |
| `POST` | `/api/evidence/:id/counterpart` | Officer/Submitter | Upload counterpart export, compute & persist LCS diff |
| `POST` | `/api/evidence/:id/reexport` | Officer/Submitter | Upload fresh re-export, compute & persist LCS diff |
| `GET` | `/api/evidence/:id/legal-request?type=kyc\|cdr` | Auth | Draft application/request to IO or Court for Sec 94 BNSS notice |
| `GET` | `/api/evidence/:id/tsr` | Auth | Honest RFC 3161 TSA metadata & chain-head anchor |
| `POST` | `/api/evidence/:id/tsa/retry` | Officer/Submitter | Retry FreeTSA anchoring for evidence & chain head |
| `POST` | `/api/capture` | Officer/Submitter | Extension live capture (corroboration-grade) |
| `POST` | `/api/demo/tamper/:evidenceId` | Officer (`DEMO_MODE`, non-prod) | Silently mutates event `seqNo: 2` for tamper demo |

---

## Limitations & Honest Forensic Scope

1. **Integrity vs. Authenticity**: SHA-256 proves a file has **not changed after ingestion/capture**, not that its contents were authentic prior to submission.
2. **Corroboration Required**: A single chat export starts at `LOW` trust; meaningful evidentiary weight requires independent corroboration (telecom KYC/CDR obtained via lawful IO/Court Section 94 BNSS process, counterpart exports, forensic device images).
3. **Human Certification**: Draft Section 63(4)(c) BSA PDFs must be reviewed and signed by the custodian and competent expert/official.
4. **Extension Capture**: WhatsApp Web DOM capture is **corroboration-grade preservation, not primary forensic acquisition**.
5. **Post-MVP Production Gaps**: Cryptographic CMS RSA signature verification of `.tsr` tokens (`openssl ts -verify` against TSA CA cert), Aadhaar eSign/DSC signing of PDFs, S3/object storage for large videos, full audit logging/rate limiting, and advocate review of statutory templates.
