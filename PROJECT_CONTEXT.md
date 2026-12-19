# PROJECT_CONTEXT.md — Kahani (कहानी)

> Complete technical context and project history handoff document. Generated strictly from repository source files, configs, git history, and verification checks (`node --check`, `tsc --noEmit`). No secrets, passwords, API keys, or tokens are included.

---

## 1. WHAT IS THIS PROJECT

- **One-paragraph summary:** **Kahani** (कहानी) is an electronic evidence integrity and chain-of-custody tracker built for Indian legal proceedings under **Section 63 of the Bharatiya Sakshya Adhiniyam (BSA), 2023**. It lets investigators, parties, lawyers, and forensic experts create legal case matters, ingest digital files (especially WhatsApp chat exports) with dual browser + server SHA-256 hashing, record every handover in an append-only tamper-evident hash chain, run automated WhatsApp forensic parsing and red-flag checks, compare counterpart/re-export chats with a word-level diff, track independent corroboration toward a trust score, draft Section 94 BNSS telecom notices, capture live WhatsApp Web chats via a Chrome extension, verify files publicly/offline, and download court-ready **draft** Section 63(4)(c) BSA PDF certificates with QR codes.
- **Problem it solves:** Per `README.md` (`PS-11 Problem Statement`), electronic evidence in Indian courts (WhatsApp exports, call recordings, CCTV clips) is frequently challenged for authenticity and gaps in chain of custody, while fabricated screenshots and edited exports cause trial delays and wrongful allegations.
- **Target users:** Parties/complainants, investigating officers / cyber cells, lawyers/advocates, forensic experts/labs, and courts/magistrates verifying evidence.
- **Main goal:** Create a verifiable cryptographic bridge from device seizure / file submission to courtroom presentation, while being honest about forensic scope (hashes prove post-ingestion integrity, *not* pre-upload truthfulness; trust requires independent corroboration).
- **Current status:** **Working local prototype / demo-ready MVP** (not deployed; no CI/CD, no auth, no automated tests). All core end-to-end flows are implemented across backend, frontend, and Chrome extension, and git commit `1dc52d3` is explicitly labeled `Final: demo-ready`, followed by two UI restyle commits (`444e32c`, `5d0d07d`).
- **Repository origin:** `https://github.com/Shixit786/Kahani.git` (branch `main`, author `Shikhar`).
- **UNCERTAIN:** Whether this was built for a hackathon, university capstone, or internal prototype — `README.md` references `PS-11 Problem Statement`, but no team info, event name, or deployment plan exists in the repo.

---

## 2. TECH STACK

| Layer | Technology | Version (from `package.json` / manifest) | Likely Reason / Role |
|---|---|---|---|
| **Backend Runtime** | Node.js (ES Modules, `"type": "module"`) | `>=18.0.0` | Native `fs`, `crypto`, `https`, `node:dns`, and ESM support. |
| **Backend Framework** | `express` | `^4.19.2` | Lightweight REST API server. |
| **Database / ODM** | MongoDB + `mongoose` | `^8.4.4` | Document storage for flexible case, evidence, corroboration map, line hashes, and custody event schemas. |
| **File Uploads** | `multer` | `^1.4.5-lts.1` | Multipart upload handling (disk storage for ingestion/linked files, memory storage for verification). |
| **PDF Generation** | `pdf-lib` | `^1.17.1` | Pure-JS generation of Section 63(4)(c) BSA draft PDF certificates without headless browser dependencies. |
| **QR Codes** | `qrcode` | `^1.5.3` | Embeds public verification URL QR code into the PDF certificate (`toDataURL` used for ESM reliability). |
| **CORS & Config** | `cors`, `dotenv` | `^2.8.5`, `^16.4.5` | Cross-origin access (including `chrome-extension://`) and `.env` loading. |
| **Dev Tooling (Backend)** | `nodemon` | `^3.1.4` | Auto-reload backend dev server (`npm run dev`). |
| **Frontend Framework** | `react`, `react-dom` | `^18.3.1` | Component-based SPA for case workspace, evidence inspection, verification, and mobile capture. |
| **Language (Frontend)** | `typescript` | `^5.5.3` | Static typing across API client, components, and pages. |
| **Bundler / Dev Server** | `vite`, `@vitejs/plugin-react` | `^5.3.4`, `^4.3.1` | Fast HMR dev server with `/api` proxy to `http://localhost:5050`. |
| **Styling** | `tailwindcss`, `postcss`, `autoprefixer` | `^3.4.6`, `^8.4.39`, `^10.4.19` | Utility-first styling implementing the maroon/cream/gold legal theme. |
| **Routing** | `react-router-dom` | `^6.24.0` | Client-side routing across 6 page views. |
| **HTTP Client** | `axios` | `^1.7.2` | Typed REST client against `/api`. |
| **UI Icons & Toasts** | `lucide-react`, `react-hot-toast` | `^0.395.0`, `^2.4.1` | Consistent SVG icons and cream pill toast notifications. |
| **Browser APIs** | Web Crypto (`crypto.subtle.digest`), `navigator.geolocation`, Clipboard API | Built-in | Zero-knowledge in-browser SHA-256 hashing and optional GPS telemetry on `/mobile`. |
| **Chrome Extension** | Manifest V3 (`chrome.tabs`, `chrome.scripting`, `captureVisibleTab`) | `v1.0.0` (MV3) | Live WhatsApp Web DOM extraction + screenshot capture. |
| **External Service** | FreeTSA (`https://freetsa.org/tsr`) | RFC 3161 | Implemented as helper in `backend/src/lib/tsa.js`, **but currently unwired** (see Section 7). |
| **Fonts** | `Montserrat`, `Playfair Display` (italic), `JetBrains Mono` | Google Fonts CDN | UI body, legal serif accent headings, and monospace hashes (current theme; note `README.md` is outdated on fonts). |
| **Unused Starter Config** | `.oxlintrc.json` | — | Leftover from Vite template; `oxlint` is not in `package.json`. |

---

## 3. ARCHITECTURE & FOLDER STRUCTURE

### Full Folder Tree (excluding `node_modules/`, `.git/`)

```text
d:\Kahani\
├── .gitignore                              # Ignores node_modules, .env, uploads, *.pdf, dist, logs, IDE files
├── README.md                               # Project overview, architecture diagram, API table, limitations (partially outdated)
├── backend\
│   ├── .env                                # Local runtime env vars (secrets omitted; not committed)
│   ├── .env.example                        # Env template: PORT, MONGODB_URI, FRONTEND_URL, DEMO_MODE
│   ├── .gitignore                          # Backend-specific ignores
│   ├── package.json                        # kahani-backend scripts (dev, start, seed) & dependencies
│   ├── package-lock.json                   # Locked backend dependency tree
│   ├── uploads\                            # Local disk storage for uploaded evidence (gitignored; contains test/seed files)
│   │   ├── <caseId>\<timestamp>-<file>     # Primary, extension-captured, and seeded evidence files
│   │   └── linked\<parentEvidenceId>\...   # Linked counterpart and fresh re-export files
│   └── src\
│       ├── server.js                       # Express app boot, CORS, 15mb JSON parser, /api mount, 404/error handlers
│       ├── seed.js                         # Idempotent demo seeder: Meena case + master & Rahul counterpart chats
│       ├── config\
│       │   └── db.js                       # Mongoose connection + hardcoded DNS servers (8.8.8.8, 1.1.1.1)
│       ├── models\
│       │   ├── Case.js                     # Case schema (title, description, partyName, partyAddress, timestamps)
│       │   ├── Evidence.js                 # Evidence schema (hashes, device metadata, senderMap, lineHashes, corroboration Map, trustLevel, linkedType, tsa*)
│       │   └── CustodyEvent.js             # Append-only custody block schema (seqNo unique per evidenceId, timestampIST, prevHash, entryHash)
│       ├── routes\
│       │   ├── index.js                    # Mounts /health, /cases, /evidence, /demo, and POST /capture
│       │   ├── cases.js                    # GET/POST /cases, GET /cases/:id, POST /cases/:id/evidence
│       │   ├── evidence.js                 # Evidence detail, events, verify-file, verify-chain, certificate, analysis, sender-map, corroboration, counterpart, reexport, legal-request, tsr
│       │   └── demo.js                     # POST /demo/tamper/:evidenceId (DEMO_MODE only)
│       ├── controllers\
│       │   ├── .gitkeep                    # Historical placeholder notes describing initial planned controllers
│       │   ├── caseController.js           # listCases (with evidence count aggregation), createCase, getCase
│       │   ├── evidenceController.js       # uploadEvidence (multer 50MB, BNS check, IP/UA, 409 mismatch guard, genesis block), getEvidence
│       │   ├── custodyController.js        # addCustodyEvent (role validation + appendCustodyEvent)
│       │   ├── verifyController.js         # verifyFile (memory multer, appends custody event), verifyChain
│       │   ├── certController.js           # getCertificate (pdf-lib A4 draft PDF, watermark, QR, Part A/B, Annex custody log)
│       │   ├── demoController.js           # tamper (DEMO_MODE guard, mutates seqNo 2 directly without rehashing)
│       │   ├── captureController.js        # handleCapture (Chrome extension live chat text + optional PNG screenshot ingestion)
│       │   └── forensicsController.js      # calculateTrustLevel, getAnalysis, updateSenderMap, updateCorroboration, uploadCounterpartOrReexport, getLegalRequestDraft
│       └── lib\
│           ├── integrity.js                # sha256File (stream), sha256Buffer, nowIST, computeEntryHash, appendCustodyEvent, verifyChain
│           ├── whatsappParser.js           # Android/iOS regex parser, message classifier, line SHA-256 hashes, 10 forensic red flags
│           ├── chatDiff.js                 # Alignment & token-by-token wordLevelDiff between original and counterpart/re-export
│           └── tsa.js                      # FreeTSA RFC 3161 DER TimeStampReq helper (NOT currently called anywhere)
├── extension\
│   ├── manifest.json                       # Manifest V3 config (activeTab, scripting, tabs; host_permissions for web.whatsapp.com & localhost:5050)
│   ├── popup.html                          # 340px popup UI styled in maroon/cream/gold legal theme
│   ├── popup.js                            # Fetches cases, injects extractWhatsAppChat(), captures screenshot, computes SHA-256, POSTs /api/capture
│   └── README.md                           # Installation and usage guide for unpacked Chrome/Edge/Brave loading
└── frontend\
    ├── .gitignore                          # Frontend ignores
    ├── .oxlintrc.json                      # Unused Vite template oxlint config
    ├── index.html                          # Entry HTML loading Montserrat, Playfair Display, JetBrains Mono (references missing /vite.svg)
    ├── package.json                        # kahani-frontend scripts (dev, build, preview) & dependencies
    ├── package-lock.json                   # Locked frontend dependency tree
    ├── postcss.config.js                   # Tailwind + Autoprefixer plugins
    ├── README.md                           # Default Vite React+TS template README
    ├── tailwind.config.js                  # Legal theme tokens (maroon, cream, ink, gold, status colors, fonts, radii, shadows)
    ├── tsconfig.json                       # Active TypeScript config used by `npm run build` (strict: true, noUnusedLocals: false)
    ├── tsconfig.app.json                   # Unused Vite template TS config
    ├── tsconfig.node.json                  # TS config for vite.config.ts
    ├── vite.config.ts                      # Vite React plugin, port 5173, /api -> http://localhost:5050 proxy
    ├── public\
    │   ├── favicon.svg                     # Unused Vite starter icon
    │   └── icons.svg                       # Unused Vite starter icon sprite
    └── src\
        ├── main.tsx                        # React 18 root mount
        ├── App.tsx                         # BrowserRouter routes (/, /cases, /cases/:id, /evidence/:id, /verify, /verify/:id, /mobile) + Toaster
        ├── index.css                       # Tailwind layers, maroon background, fixed geometric SVG overlay, .font-serif-italic, .card-dark, .card-light (has minor unstaged formatting diff)
        ├── App.css                         # Unused Vite starter CSS
        ├── assets\                         # Unused starter assets (hero.png, react.svg, vite.svg)
        ├── lib\
        │   └── api.ts                      # Axios client (/api) + all TypeScript interfaces and API wrapper functions
        ├── components\
        │   ├── Navbar.tsx                  # Fixed top bar with gavel logo, nav links, "Open Cases" pill, mobile cream slide-down menu
        │   ├── Button.tsx                  # Variants: primary (white pill + dark arrow circle), secondary, ghost, danger
        │   ├── Card.tsx                    # Variants: dark (glass surface on maroon), light (cream card); glow options
        │   ├── Badge.tsx                   # Cream pill badges with colored dot (status & role variants) + roleBadgeVariant helper
        │   ├── HashText.tsx                # Truncated monospace hash with hover full-hash tooltip and copy button
        │   ├── Input.tsx                   # Dark/light styled text input with label, hint, error
        │   ├── Select.tsx                  # Dark/light styled dropdown select
        │   └── Modal.tsx                   # Cream-themed modal with Esc close, scroll lock, backdrop click close
        └── pages\
            ├── Home.tsx                    # Hero with 4 tilted cream cards, CTAs, #about forensic framework section, stats strip
            ├── Cases.tsx                   # Case registry grid (cream cards), search filter, New Case modal
            ├── CaseDetail.tsx              # Case header, party metadata card, evidence table, drag-and-drop upload modal with live SHA-256 scan & BNS declaration
            ├── EvidenceDetail.tsx          # Largest page (1526 lines): evidence card, trust/TSA badges, SHA-256 card, 5-tab WhatsApp Forensic Suite, file/chain verify, ghost tamper button, custody timeline, event & legal notice modals
            ├── PublicVerify.tsx            # Zero-knowledge Web Crypto cleanroom verifier, evidence ID lookup, sealed record summary, offline certutil/sha256sum commands
            └── MobileCapture.tsx           # Mobile-friendly capture form with client SHA-256, optional GPS telemetry, BNS declaration, and evidence lock result
```

### How the Parts Connect

- **Frontend (`localhost:5173`) → Backend (`localhost:5050`):** `frontend/src/lib/api.ts` calls `/api/*`, which Vite's dev proxy (`frontend/vite.config.ts`) forwards to `http://localhost:5050`.
- **Chrome Extension → Backend (`localhost:5050`):** `extension/popup.js` calls `http://localhost:5050/api/cases` and `http://localhost:5050/api/capture` directly (permitted by `host_permissions` and Express CORS), then links users to `http://localhost:5173/evidence/<id>`.
- **Backend → MongoDB & Disk:** Express controllers persist metadata/hashes/custody events in MongoDB (`Case`, `Evidence`, `CustodyEvent`) and raw bytes on local disk under `backend/uploads/`.
- **Certificate QR → Public Verify Page:** `certController.js` encodes `${FRONTEND_URL}/verify/${evidence._id}` into the PDF QR code.

### End-to-End Data Flow (Primary Evidence Ingestion → Court Verification)

1. User selects/drops a file in `CaseDetail.tsx` (or `MobileCapture.tsx`).
2. Browser computes `clientSha256` locally using `crypto.subtle.digest('SHA-256', buffer)`. (In `CaseDetail.tsx`, a typing animation displays the hash.)
3. User fills device metadata, checks the statutory BNS declaration, and submits `multipart/form-data` to `POST /api/cases/:id/evidence`.
4. `evidenceController.js` saves the file via Multer to `uploads/<caseId>/<timestamp>-<sanitizedName>`, validates `Case`, BNS declaration, `uploadedBy`, and `deviceType`, and captures `uploaderIp` + `userAgent`.
5. `integrity.js#sha256File()` streams the saved file from disk and computes `serverSha256`.
6. **409 Mismatch Guard:** If `clientSha256` is supplied and differs from `serverSha256`, the uploaded file is deleted immediately (`fs.unlinkSync`) and HTTP `409` returns both hashes.
7. If matched, `Evidence.create(...)` persists the record, and `appendCustodyEvent(...)` creates `seqNo: 1` with `prevHash = "0".repeat(64)` and `entryHash = SHA256(JSON.stringify(canonical))`.
8. Response returns `{ evidence, lockedAtIST }`. Frontend displays the cream/green "Hash locked & sealed" card and refreshes the case table.
9. Later, opening `/evidence/:id` fetches `GET /api/evidence/:id`, `GET /api/evidence/:id/tsr`, and (for `.txt` / `text/*` files) `GET /api/evidence/:id/analysis` to parse messages, extract senders, flag anomalies, and compute `trustLevel`.
10. Custody actions, file verification (`POST /api/evidence/:id/verify-file`), sender mappings, corroboration toggles, and linked counterpart/re-export uploads all append new blocks to `CustodyEvent`.
11. `GET /api/evidence/:id/certificate` verifies the chain, generates a QR code pointing to `/verify/:id`, and streams a `DRAFT`-watermarked A4 PDF.
12. Anyone opening `/verify/:id` can independently hash their local file inside the browser (no upload) or copy offline CLI commands (`certutil` / `sha256sum`) and compare against the sealed hash.

---

## 4. HOW IT WORKS (Feature by Feature)

### 4.1 Case Management
- **Files:** `backend/src/models/Case.js`, `backend/src/controllers/caseController.js`, `backend/src/routes/cases.js`, `frontend/src/pages/Cases.tsx`, `frontend/src/pages/CaseDetail.tsx`.
- **Logic:** Simple CRUD (no edit/delete endpoints). `listCases` runs a MongoDB `$match` + `$group` aggregation on `Evidence` to attach `evidenceCount` to each case. `getCase` returns the case plus its evidence sorted newest-first. `Cases.tsx` filters client-side by title, party, or description.

### 4.2 Dual-Hash Evidence Upload & BNS Declaration
- **Files:** `backend/src/controllers/evidenceController.js`, `backend/src/models/Evidence.js`, `backend/src/lib/integrity.js`, `frontend/src/pages/CaseDetail.tsx`, `frontend/src/pages/MobileCapture.tsx`.
- **Logic:** Multer enforces a 50 MB limit. Upload requires `declarationAccepted` (`true`/`"true"`), `uploadedBy`, and `deviceType` (`Computer`, `Mobile`, `Flash Drive`, `Cloud`, `Other`). Browser computes SHA-256 pre-upload; server streams SHA-256 post-upload and rejects mismatches with HTTP `409` while deleting the file. Captures `uploaderIp` (`x-forwarded-for` first entry or socket remote address) and `userAgent`. Any unexpected error deletes the file from disk.
- **Mobile Capture (`/mobile`):** Reuses `POST /api/cases/:id/evidence`, sets `deviceType: 'Mobile'`, stores optional browser GPS coordinates in `deviceId`, and notes `navigator.platform` + user-agent prefix.

### 4.3 Append-Only Chain of Custody & Tamper Detection
- **Files:** `backend/src/models/CustodyEvent.js`, `backend/src/lib/integrity.js`, `backend/src/controllers/custodyController.js`, `backend/src/controllers/verifyController.js`, `backend/src/controllers/demoController.js`.
- **Algorithm:**
  - `GENESIS_HASH = '0'.repeat(64)`.
  - `timestampIST` format: `DD/MM/YYYY HH:mm:ss IST` (calculated as `Date.now() + 5.5 * 3600 * 1000` using UTC getters).
  - Canonical object key order (**must never change**):
    ```js
    { evidenceId, seqNo, action, actor, actorRole, details, timestampIST, prevHash }
    ```
  - `entryHash = sha256(JSON.stringify(canonical))` (lowercase hex).
  - Unique compound index `{ evidenceId: 1, seqNo: 1 }` prevents duplicate sequence numbers.
  - `verifyChain(evidenceId)` loads all events sorted by `seqNo: 1`, validates `ev.prevHash === expectedPrevHash`, and recomputes `entryHash`. Returns `{ ok, brokenAt, reason }`.
- **File Re-Verification:** `POST /api/evidence/:id/verify-file` buffers uploaded file in memory (50 MB max), hashes it, compares to `evidence.sha256`, and **always** appends a custody event (`Integrity verification: MATCH` or `MISMATCH`, `actorRole: 'Expert'`). In `EvidenceDetail.tsx`, mismatches render a side-by-side `DiffHashDisplay` highlighting every differing hex character.
- **Demo Tamper:** `POST /api/demo/tamper/:evidenceId` (guarded by `process.env.DEMO_MODE === 'true'`) uses `CustodyEvent.updateOne` directly on `seqNo: 2` to overwrite `details`, `timestampIST` (`01/01/2000 00:00:00 IST`), and `actor` (`Unknown Intruder`) without updating hashes. The frontend "Simulate Tamper" button calls it and immediately re-runs `verifyChain`, pulsing the broken timeline node red.

### 4.4 Section 63(4)(c) BSA 2023 Draft Certificate PDF
- **Files:** `backend/src/controllers/certController.js`, `backend/src/routes/evidence.js` (`GET /api/evidence/:id/certificate`).
- **Logic:** Uses `pdf-lib` (A4, `595.28 × 841.89`, Helvetica / HelveticaBold) with a diagonal `DRAFT — to be reviewed and signed by party / expert` watermark on every page, top-right QR code pointing to `${FRONTEND_URL}/verify/${evidence._id}`, **Part A** (party details, device checkbox row, hardware IDs, SHA-256 hash + algorithm checkboxes with `SHA-256` checked, genesis IST date/time, blank place/signature lines), **Part B** (blank expert name/designation, device & hash fields, blank signature lines), and an **Annex — Chain of Custody Log** showing live `verifyChain` status and a striped table of all events (truncated hashes). Sent inline as `application/pdf`.

### 4.5 WhatsApp Forensic Parser & Red Flags Engine
- **Files:** `backend/src/lib/whatsappParser.js`, `backend/src/controllers/forensicsController.js`.
- **Formats Parsed:**
  - Android: `^(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202F]?[apAP][mM])?)\s+-\s+(.+)$`
  - iOS: `^\[(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202F]?[apAP][mM])?)\]\s+(.+)$`
- **Multi-line & Classification:** Continuation lines append to `currentEntry.text` with `\n` and recompute `lineHash = sha256("${date}|${time}|${sender}|${text.trim()}")`. Classifies `system` (no `: ` separator, encryption notice, security code change, disappearing messages), `media` (`<Media omitted>` / `(file attached)`), `deleted` (`This message was deleted` / `You deleted this message`), `edited` (`<This message was edited>` / ` (edited)`), or `message`.
- **Sender Discovery:** Detects phone-number-formatted senders via `/^[+]?[\d\s-]{10,}$/`. Non-phone senders default to `source: 'user-entered'` and trigger a red flag.
- **10 Red Flag Rules:**
  1. `missing_encryption_header` (MEDIUM)
  2. `mixed_formats` — Android + iOS headers in same file (HIGH)
  3. `mixed_unicode_spaces` — standard space + U+202F narrow no-break space before am/pm (MEDIUM; **has bug**, see Section 7)
  4. `unparseable_lines` — lines before first valid timestamp header (MEDIUM)
  5. `sender_name_only` — contact saved by name without phone number (MEDIUM)
  6. `edited_messages` (LOW)
  7. `security_code_changed` — reinstall / SIM swap / phone change event (MEDIUM)
  8. `disappearing_messages` (LOW)
  9. `non_chronological` — date moves backwards (HIGH; ignores time-of-day)
  10. `export_delay` — >24h gap between last message date and `uploadDate` (LOW)
  - Empty/invalid input returns a single `empty_file` flag (mismatched key format; see Section 7).

### 4.6 Corroboration Checklist, Trust Scoring & Section 94 BNSS Notices
- **Files:** `backend/src/controllers/forensicsController.js`, `backend/src/models/Evidence.js`, `frontend/src/pages/EvidenceDetail.tsx`.
- **7 Corroboration Keys (stored as Mongoose `Map`):** `senderNumberRecorded`, `counterpartMatch`, `freshReexport`, `telecomKyc`, `cdrLocation`, `deviceForensics`, `expertCertificate` (each `{ status: 'pending'|'done'|'failed', by, at, note }`).
- **Actual `calculateTrustLevel()` Formula (code truth):**
  - `independentDoneCount` = count of `done` among `{ counterpartMatch, freshReexport, telecomKyc, cdrLocation, deviceForensics, senderNumberRecorded }`.
  - `HIGH` if `independentDoneCount >= 2 && expertCertificate === 'done'`.
  - `MEDIUM` if any of `counterpartMatch`, `freshReexport`, `telecomKyc`, `cdrLocation`, or `deviceForensics` is `done`.
  - `LOW` otherwise. *(Note: the code comment only mentions 3 keys for `MEDIUM`, omitting `cdrDone` and `deviceDone`, and doesn't mention `senderNumberRecorded` counting toward `HIGH`.)*
- **Sender Mapping (`POST /api/evidence/:id/sender-map`):** Maps sender display label to phone number, saves to `evidence.senderMap`, and appends a custody event.
- **Legal Request Drafts (`GET /api/evidence/:id/legal-request?type=kyc|cdr`):** Returns `text/plain` draft notices under **Section 94 BNSS** (also references Section 91 CrPC for CDR) addressed to Telecom Service Provider Nodal Officers (Jio / Airtel / Vi), pre-filled with case title, evidence SHA-256, IST date, and mapped sender phone numbers.

### 4.7 Side-by-Side Chat Diff Engine
- **Files:** `backend/src/lib/chatDiff.js`, `backend/src/controllers/forensicsController.js` (`POST /api/evidence/:id/counterpart` and `/reexport`), `frontend/src/pages/EvidenceDetail.tsx`.
- **Logic:** Uploads linked file to `uploads/linked/<parentEvidenceId>/`, creates a linked `Evidence` document (`linkedType: 'counterpart' | 'reexport'`, `parentEvidenceId`), appends a custody event on the **parent** evidence, marks `counterpartMatch` or `freshReexport` as `done`, recomputes `trustLevel`, parses both files, and runs `computeChatDiff(originalMessages, counterpartMessages)`.
- **Alignment & Diff Algorithm:**
  - For each original message, searches unmatched counterpart messages for (1) exact `lineHash` match, or (2) matching `date` AND `time`.
  - Exact text match → `unchanged`; same date/time with different text → `modified` with `wordLevelDiff` (splits on `/(\s+)/`, compares tokens strictly by array index); unmatched original → `removed`; unmatched counterpart → `added`.

### 4.8 RFC 3161 Timestamping Helper (Partially Wired)
- **Files:** `backend/src/lib/tsa.js`, `backend/src/routes/evidence.js` (`GET /api/evidence/:id/tsr`), `backend/src/models/Evidence.js`.
- **Logic:** `getFreeTsaToken(sha256Hash)` manually constructs a minimal DER-encoded RFC 3161 `TimeStampReq` for SHA-256 (`OID 2.16.840.1.101.3.4.2.1`), POSTs it to `https://freetsa.org/tsr` with a 4-second timeout, and returns `{ tokenBase64, tsaTime, tsaStatus: 'verified' }` or `null` on failure. **However, no route or controller calls it** (see Section 7).

### 4.9 Public Trustless Verification Portal (`/verify`, `/verify/:id`)
- **Files:** `frontend/src/pages/PublicVerify.tsx`.
- **Logic:** Hashes any dropped file completely client-side via `crypto.subtle.digest('SHA-256', ...)` (zero bytes uploaded). Optionally looks up an Evidence ID via `GET /api/evidence/:id`, `GET /api/evidence/:id/verify-chain`, and `GET /api/evidence/:id/tsr`, comparing hashes live. Always displays copyable offline CLI commands:
  - Windows: `certutil -hashfile "<filename>" SHA256`
  - Linux/macOS: `sha256sum "<filename>"`

### 4.10 Kahani Capture — Manifest V3 Chrome Extension
- **Files:** `extension/manifest.json`, `extension/popup.html`, `extension/popup.js`, `extension/README.md`.
- **Logic:** On popup open, fetches `GET http://localhost:5050/api/cases`. On click of "Capture Last 10 Messages", checks active tab is `web.whatsapp.com`, injects `extractWhatsAppChat()` via `chrome.scripting.executeScript` to read the chat title (`header span[title]` or `#main header span[dir="auto"]`) and the last 10 `[data-pre-plain-text]` elements, prepends an encryption header string, captures a visible-tab PNG via `chrome.tabs.captureVisibleTab`, computes client SHA-256 with `crypto.subtle`, and POSTs JSON to `POST http://localhost:5050/api/capture`. `captureController.js` verifies SHA-256 (409 on mismatch), saves both the `.txt` export and linked `screenshot` `.png` evidence records, populates `lineHashes`/`senderMap`, and appends genesis custody events to each.

### 4.11 Seed Data (`npm run seed`)
- **Files:** `backend/src/seed.js`.
- **Logic:** Idempotently removes any prior `"Meena — WhatsApp Threat Case"` and its files/evidence/custody events, then seeds:
  - Case: `Meena — WhatsApp Threat Case` (Section 351(2) BNS criminal intimidation complaint by Meena Kumari).
  - Master evidence: `whatsapp_chat_export.txt` (12-line Android Hinglish export containing encryption header, multi-line threat, `<Media omitted>`, deleted message, edited message, and security code change) with 4 custody events, `senderMap`, `lineHashes`, 4 corroboration items done (`senderNumberRecorded`, `counterpartMatch`, `deviceForensics`, `expertCertificate`), `trustLevel: 'HIGH'`, `tsaStatus: 'verified'`.
  - Linked counterpart evidence: `rahul_counterpart_export.txt` (missing the 09:16 am multi-line threat and rewording the 09:18 am threat innocently), `linkedType: 'counterpart'`, `trustLevel: 'MEDIUM'`, 1 custody event.

---

## 5. HISTORY: WHAT HAPPENED, IN ORDER

All 9 commits on `main` occurred on **2026-10-24** (IST `+0530`) within ~2.6 hours, authored by `Shikhar`:

1. **`d21c250` (13:27 IST) — `Backend complete: hashing, custody chain, verify, certificate PDF`** (23 files, +3445 lines)
   - Built initial Express + Mongoose backend (`server.js`, `db.js`, `Case`, `Evidence`, `CustodyEvent`), `integrity.js`, `caseController.js`, `evidenceController.js`, `custodyController.js`, `verifyController.js`, `certController.js`, `demoController.js`, `seed.js`, routes, `.env.example`, `.gitignore`.
   - Initial CORS used `FRONTEND_URL`; PDF QR code pointed to `/evidence/${evidence._id}`.
2. **`9af5b6a` (14:00 IST) — `Frontend complete: dark aesthetic, case workspace, evidence ledger, custody timeline, file & chain verification`** (35 files, +5742/-2 lines)
   - Scaffolded React 18 + TS + Vite + Tailwind app with original dark aesthetic (`#0B0B0F` / `#14141A` / emerald `#10B981`, `Inter` / `Instrument Serif` / `JetBrains Mono`).
   - Built `api.ts`, UI components, and pages (`Home`, `Cases`, `CaseDetail`, `EvidenceDetail`). Updated `backend/src/seed.js`.
3. **`eb966ce` (14:28 IST) — `Refactor Cases and CaseDetail pages: serif italic titles, hover lift, party details card, evidence table, and empty state`** (2 files, +332/-194 lines)
   - Refined layout/typography of `Cases.tsx` and `CaseDetail.tsx`.
4. **`7681b30` (14:39 IST) — `Phase 1: Drag-and-drop evidence upload with live crypto.subtle scan, BNS declaration, IP/UA capture, 409 mismatch card, and hash locked card`** (4 files, +516/-174 lines)
   - Extended `Evidence.js` and `evidenceController.js` with BNS declaration enforcement, `uploaderIp`, `userAgent`, and added drag-drop + live hash typing + 409/locked cards in `CaseDetail.tsx`. Also updated `.gitignore` (1 line).
5. **`0fb3e76` (14:41 IST) — `Phase 2: Evidence page with timeline glow, diff hash highlight, custody presets, and ghost simulate tamper`** (1 file, +336/-226 lines)
   - Enhanced `EvidenceDetail.tsx` with glowing vertical timeline, character-by-character hash mismatch highlight (`DiffHashDisplay`), preset custody actions, and ghost "Simulate Tamper" button.
6. **`e58edf4` (14:42 IST) — `MVP complete: Phases 1-3 verified (upload, custody ledger, verify, certificate draft, dark aesthetic)`** (empty/milestone commit)
   - Marked MVP milestone for upload, custody ledger, verify, and draft certificate.
7. **`1dc52d3` (14:54 IST) — `Final: demo-ready`** (19 files, +3011/-103 lines)
   - Added WhatsApp forensic suite (`whatsappParser.js`, `chatDiff.js`, `tsa.js`, `forensicsController.js`), public verification portal (`PublicVerify.tsx`), Chrome extension (`extension/*`, `captureController.js`, `POST /api/capture`), expanded `seed.js` with counterpart export, added `README.md`, raised Express JSON body limit to `15mb`, relaxed CORS to accept `chrome-extension://` (and inadvertently all origins), and changed certificate QR URL from `/evidence/:id` to `/verify/:id`.
8. **`444e32c` (15:46 IST) — `Restyle frontend to premium legal theme (maroon, cream, gold accents, Playfair Display)`** (17 files, +903/-631 lines)
   - Replaced dark/emerald Tailwind tokens with maroon (`#3A0A10`/`#2A070B`), cream (`#EFE7DC`/`#E4D9CA`), gold (`#C9A35B`), `Montserrat`, and `Playfair Display` italic across config, components, and pages.
9. **`5d0d07d` (16:03 IST) — `Apply legal theme to page layouts: Navbar, Hero tilted cards, cream result cards, timeline, diff, mobile capture, and extension`** (9 files, +1080/-410 lines)
   - Applied new legal theme to layouts, added `MobileCapture.tsx` (`/mobile`), restyled `extension/popup.html`, updated `Navbar.tsx`, `Home.tsx` tilted cards, cream diff panel, timeline, and `PublicVerify.tsx`.
10. **Current uncommitted change:** Minor whitespace/blank-line formatting diff in `frontend/src/index.css` (no functional change).

---

## 6. WHY: KEY DECISIONS & REASONING

- **Dual SHA-256 (Web Crypto client + streaming server):** Detects in-transit corruption/tampering before storing evidence, while keeping memory usage bounded on disk uploads via streaming (`sha256File`).
- **Canonical plain-object hashing in `integrity.js`:** Explicitly avoids passing raw Mongoose documents to `JSON.stringify` because key order or Mongoose metadata would break hash determinism. Also deliberately disables Mongoose `timestamps` on `CustodyEvent` so `timestampIST` string is the single source of truth.
- **QR code via `QRCode.toDataURL` instead of `toBuffer`:** Inline comment in `certController.js` notes `toDataURL` is more reliable in ESM.
- **QR code target changed from `/evidence/:id` to `/verify/:id` (`1dc52d3`):** Allows magistrates/public verifiers to land directly on the zero-knowledge verification portal with offline CLI commands rather than the internal case view.
- **DRAFT watermark + honest trust model:** Reflects Indian legal reality under Section 63 BSA — a tool cannot self-certify truthfulness, so `LOW` trust is the default regardless of file formatting, and PDFs require human review and signature.
- **Hardcoded DNS servers (`8.8.8.8`, `1.1.1.1`) in `backend/src/config/db.js`:** UNCERTAIN exact trigger, likely added to resolve Node.js DNS SRV resolution issues on Windows/local networks when connecting to MongoDB Atlas.
- **Express JSON limit raised to `15mb` (`1dc52d3`):** Required so `POST /api/capture` can accept base64-encoded PNG tab screenshots from the Chrome extension.
- **Visual pivot (dark/emerald → maroon/cream/gold):** Shifted from a generic cyber/security SaaS aesthetic to a courtroom/legal aesthetic (`Playfair Display`, gavel icon, parchment-cream result cards).
- **No external diff library / custom `tsa.js`:** Zero-dependency choices kept `backend/package.json` minimal, though at the cost of accuracy/completeness (see Section 7).
- **Legacy starter files kept:** Vite template files (`App.css`, `assets/*`, `.oxlintrc.json`, `tsconfig.app.json`) were left untouched after scaffolding.

---

## 7. CURRENT STATE

### Verification Checks Performed
- `npx tsc --noEmit` in `frontend/` → **Passed (`TSC_EXIT=0`)**.
- `node --check` on every `.js` file in `backend/src/` → **Passed (`NODE_CHECK_DONE`, zero syntax errors)**.
- *Note:* Runtime testing against live MongoDB and live WhatsApp Web was **not** performed during this documentation pass.

### Fully Working (Implemented & Structurally Sound)
- Case CRUD (`GET /api/cases`, `POST /api/cases`, `GET /api/cases/:id`) with evidence count aggregation.
- Dual-hash file upload (`POST /api/cases/:id/evidence`) with BNS declaration check, 409 mismatch guard, IP/UA capture, and genesis custody block.
- Append-only custody event logging (`POST /api/evidence/:id/events`) and chain audit (`GET /api/evidence/:id/verify-chain`).
- File re-verification (`POST /api/evidence/:id/verify-file`) with custody logging and character-level mismatch highlighting.
- Demo tamper simulation (`POST /api/demo/tamper/:evidenceId` when `DEMO_MODE=true`).
- Draft Section 63(4)(c) BSA PDF certificate generation with watermark, QR code, Part A/B, and Custody Annex.
- Public cleanroom browser hashing + offline CLI commands (`/verify`, `/verify/:id`).
- Mobile capture page (`/mobile`) with client SHA-256 and optional GPS coordinates.
- WhatsApp parser, red-flag checks (9 of 10 cleanly), sender mapping, corroboration checklist, trust score computation, and Section 94 BNSS KYC/CDR draft notices.
- Linked counterpart/re-export upload and immediate in-session diff display.
- Idempotent demo seed script (`npm run seed`).

### Half-Done, Broken, or Buggy
1. **FreeTSA RFC 3161 Timestamping is unwired:** `backend/src/lib/tsa.js` (`getFreeTsaToken`) is **never called anywhere**. Real uploads remain `tsaStatus: 'pending'` with `tsaToken: null`; only `seed.js` fakes `tsaStatus: 'verified'` (still with `tsaToken: null`). Also `tsa.js` omits the `certReq` field and only handles single-byte DER length encoding.
2. **Chrome Extension export format vs. `whatsappParser.js` mismatch:** `extension/popup.js` writes WhatsApp Web's `[time, date] Sender: text` format from `data-pre-plain-text` and a bare encryption line with no timestamp. `whatsappParser.js`'s `IOS_HEADER_REGEX` expects `[date, time]` and treats the bare header as an `unparseable_lines` red flag — captured chats will likely fail to parse messages cleanly.
3. **Diff result is NOT persisted / reloaded:** `EvidenceDetail.tsx` only shows `diffResult` immediately after uploading a counterpart/re-export. Reloading `/evidence/:id` loses the diff view even for the seeded Meena/Rahul pair (and there is no `GET` endpoint to list/diff linked evidence).
4. **False-positive `mixed_unicode_spaces` red flag (`whatsappParser.js`):** Regex `/\s[apAP][mM]/` matches `\u202F` because JS `\s` includes narrow no-break spaces, so any file containing `\u202F` increments *both* counters and falsely triggers the flag.
5. **`whatsappParser.js` empty-file schema mismatch:** Empty/invalid input returns `{ rule: 'empty_file', severity: 'HIGH', message: '...' }` instead of `{ id, severity, title, description }` expected by `EvidenceDetail.tsx`.
6. **Non-functional `DEMO_MODE` DB-less fallback:** `db.js` warns `"running in DEMO_MODE (no persistence)"` when `MONGODB_URI` is empty, but leaves Mongoose disconnected with no in-memory fallback, so API queries will fail/timeout.
7. **Upright `<em>` serif headings (`Home.tsx`, `Cases.tsx`):** Both pages use `<em className="font-serif-italic font-normal not-italic text-gold">`, where Tailwind's `not-italic` utility overrides `.font-serif-italic`'s `font-style: italic`.
8. **Missing `/vite.svg`:** `frontend/index.html` links `/vite.svg`, which does not exist in `frontend/public/` (only `favicon.svg` and `icons.svg` exist).
9. **Outdated `seed.js` cleanup path:** Deletes `uploads/linked/<caseId>` instead of `uploads/linked/<parentEvidenceId>` (which `forensicsController.js` uses).
10. **Inconsistent theme inside `EvidenceDetail.tsx` WhatsApp tabs:** Messages, Red Flags, Senders, and Corroboration tabs still contain legacy dark-theme classes (`bg-black/40`, `bg-black/30`, `emerald-400`, `amber-500`) from before the maroon/cream/gold restyle.

### Known Security Issues, Limitations & Technical Debt
- **No authentication, authorization, or rate limiting:** All routes are open; actor names and roles are trusted from request body.
- **CORS allows all origins with `credentials: true` (`backend/src/server.js`):** Both branches of the `if` statement call `callback(null, true)`, ignoring `FRONTEND_URL`.
- **XSS sink in Chrome extension:** `extension/popup.js` injects `extracted.chatName` into `statusEl.innerHTML` without HTML escaping.
- **Sensitive metadata exposed publicly:** `GET /api/evidence/:id` (used by `/verify/:id`) returns server `storagePath`, `uploaderIp`, and `userAgent`.
- **Unsanitized upload directory params:** `caseId` / `parentId` route params are passed directly into `path.join(process.cwd(), 'uploads', ...)` without ObjectId validation. Also assumes backend `cwd` is `backend/`.
- **Simulate Tamper always visible:** Rendered in `EvidenceDetail.tsx` regardless of backend `DEMO_MODE`; clicking when `DEMO_MODE !== 'true'` triggers a 403 toast.
- **Hardcoded URLs in extension:** `http://localhost:5050` and `http://localhost:5173` in `extension/popup.js` and `manifest.json`.
- **Hardcoded DNS servers:** `dns.setServers(["8.8.8.8", "1.1.1.1"])` in `backend/src/config/db.js`.
- **Weak diff algorithm (`chatDiff.js`):** Index-based token diff shifts everything after a single inserted/deleted word; matching checks `date && time` without `sender`; comment claims timestamp-window filtering, which is not implemented.
- **Parser date assumptions (`whatsappParser.js`):** Hardcoded `DD/MM/YYYY`; chronological check ignores time-of-day.
- **GET side effects & partial save bug:** `GET /api/evidence/:id/analysis` mutates DB fields and won't save newly computed `lineHashes` unless `senderMap` is empty or `trustLevel` changed.
- **Certificate PDF pagination & font encoding:** `certController.js` lacks per-row page breaks in the custody table loop and uses standard `Helvetica` (cannot render Devanagari/Unicode scripts outside WinAnsi).
- **`MobileCapture.tsx` defaults:** Statutory BNS declaration checkbox starts pre-checked (`useState(true)`), unlike `CaseDetail.tsx` (`false`); uses deprecated `navigator.platform`.
- **Trust calculation comment drift:** `calculateTrustLevel` docstring doesn't match the actual keys checked for `MEDIUM`/`HIGH`.
- **Unused code & imports:** Unused imports in `evidenceController.js` (`nowIST`), `custodyController.js` (`CustodyEvent`), `verifyController.js` (`CustodyEvent`), `forensicsController.js` (`sha256Buffer`), `certController.js` (`LIGHT_GREY`), `tsa.js` (`crypto`), plus unused starter files (`frontend/src/App.css`, `frontend/src/assets/*`, `frontend/public/*`, `frontend/.oxlintrc.json`, `frontend/tsconfig.app.json`, `backend/src/controllers/.gitkeep`).
- **Fonts mismatch in `extension/popup.html` & `README.md`:** `extension/popup.html` imports unused `Playfair Display` and omits `JetBrains Mono`. `README.md` still references `Inter` / `Instrument Serif`.
- **No automated test suite** in backend or frontend.
- **Unstaged file:** `frontend/src/index.css` has minor whitespace changes.

---

## 8. HOW TO RUN IT

### Prerequisites
- Node.js `>=18.0.0`
- MongoDB (local `127.0.0.1:27017` or Atlas URI)
- Google Chrome / Edge / Brave (optional, for the extension)

### Environment Variables (`backend/.env` — names only, NO secret values)
From `backend/.env` and `backend/.env.example`:
- `PORT` (default `5050`)
- `MONGODB_URI` (required for persistence)
- `FRONTEND_URL` (default `http://localhost:5173`; used for certificate QR code URL)
- `DEMO_MODE` (`true` enables `POST /api/demo/tamper/:evidenceId`)

### Setup & Run Commands

1. **Backend**
   ```powershell
   cd backend
   npm install
   # Ensure backend/.env has MONGODB_URI, PORT, FRONTEND_URL, DEMO_MODE
   npm run seed   # Seeds "Meena — WhatsApp Threat Case" + master & counterpart chats
   npm run dev    # Starts nodemon src/server.js on http://localhost:5050
   # Production: npm start
   ```
2. **Frontend**
   ```powershell
   cd frontend
   npm install
   npm run dev    # Starts Vite dev server on http://localhost:5173 (proxies /api -> 5050)
   ```
3. **Chrome Extension (Optional)**
   - Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, select `d:\Kahani\extension`.
   - Open `https://web.whatsapp.com`, enter a chat, click the **Kahani Capture** icon, choose a case, and click **Capture Last 10 Messages**.

### Build & Check Commands
- **Frontend build:** `cd frontend; npm run build` (runs `tsc && vite build`)
- **Frontend preview:** `cd frontend; npm run preview`
- **Frontend typecheck only:** `cd frontend; npx tsc --noEmit`
- **Backend syntax check:** `Get-ChildItem backend/src -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }`
- **Health check:** `GET http://localhost:5050/api/health` → `{ "ok": true }`
- **Tests:** None configured (`npm test` does not exist in either package).

### Frontend Routes
`/` (`Home`), `/cases` (`Cases`), `/cases/:id` (`CaseDetail`), `/evidence/:id` (`EvidenceDetail`), `/verify` & `/verify/:id` (`PublicVerify`), `/mobile` (`MobileCapture`).

### Backend API Endpoints
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check (`{ ok: true }`) |
| `GET` | `/api/cases` | List cases with `evidenceCount` |
| `POST` | `/api/cases` | Create case |
| `GET` | `/api/cases/:id` | Case details + evidence list |
| `POST` | `/api/cases/:id/evidence` | Multipart evidence upload + BNS check + dual SHA-256 |
| `GET` | `/api/evidence/:id` | Evidence record + sorted custody chain |
| `POST` | `/api/evidence/:id/events` | Append custody event |
| `POST` | `/api/evidence/:id/verify-file` | Re-hash uploaded file & append audit event |
| `GET` | `/api/evidence/:id/verify-chain` | Full chain cryptographic audit |
| `GET` | `/api/evidence/:id/certificate` | Stream draft Section 63(4)(c) BSA PDF |
| `GET` | `/api/evidence/:id/analysis` | WhatsApp parsing, red flags, trust score, corroboration |
| `POST` | `/api/evidence/:id/sender-map` | Map sender label to phone number |
| `POST` | `/api/evidence/:id/corroboration/:item` | Toggle/update corroboration checklist item |
| `POST` | `/api/evidence/:id/counterpart` | Upload counterpart export & return diff |
| `POST` | `/api/evidence/:id/reexport` | Upload fresh re-export & return diff |
| `GET` | `/api/evidence/:id/legal-request?type=kyc\|cdr` | Generate Section 94 BNSS plain-text notice |
| `GET` | `/api/evidence/:id/tsr` | Return stored RFC 3161 TSA metadata |
| `POST` | `/api/capture` | Chrome extension live WhatsApp chat + screenshot ingestion |
| `POST` | `/api/demo/tamper/:evidenceId` | `DEMO_MODE`-only: silently mutates `seqNo: 2` |

---

## 9. NEXT STEPS (Priority Order)

1. **Fix `whatsappParser.js` bugs & extension compatibility:**
   - Fix `normalSpaceCount` regex so `\u202F` doesn't falsely trigger `mixed_unicode_spaces`.
   - Support WhatsApp Web's `[time, date] Sender: text` format and bare encryption header emitted by `extension/popup.js`.
   - Align the `empty_file` flag shape with `{ id, severity, title, description }`.
   - Add time-of-day comparison to chronological check and guard WhatsApp analysis to actual chat files.
2. **Wire up FreeTSA (`backend/src/lib/tsa.js`):**
   - Call `getFreeTsaToken()` asynchronously (or non-blocking) on evidence upload and extension capture; persist `tsaToken`, `tsaTime`, `tsaStatus`; add `certReq` and multi-byte DER length support.
3. **Persist & expose linked evidence diffs:**
   - Add a `GET /api/evidence/:id/diff` (or return linked counterpart/re-export IDs in `GET /api/evidence/:id`) so the seeded Meena/Rahul diff and uploaded diffs survive page reloads.
   - Replace index-based `wordLevelDiff` with a real LCS/Myers diff library or implementation; match counterpart messages using `sender` + timestamp window.
4. **Tighten security before any deployment:**
   - Fix `server.js` CORS to actually allowlist `FRONTEND_URL` + extension origin instead of returning `true` unconditionally.
   - Escape `extracted.chatName` in `extension/popup.js` before inserting into `innerHTML`.
   - Validate Mongo ObjectIds on all `:id` params before touching filesystem paths in Multer storage.
   - Redact `storagePath`, `uploaderIp`, and `userAgent` on the public verification endpoint.
   - Add authentication/RBAC (Party / Lawyer / Expert / Court) and hide "Simulate Tamper" when `DEMO_MODE !== 'true'`.
5. **Fix minor UI/doc polish issues:**
   - Remove `not-italic` from `<em>` tags in `Home.tsx` and `Cases.tsx` so `Playfair Display` italic actually renders.
   - Restyle the remaining dark-theme WhatsApp forensic tabs inside `EvidenceDetail.tsx` to match the maroon/cream/gold theme.
   - Default `MobileCapture.tsx` BNS declaration checkbox to `false` (require explicit consent) and replace deprecated `navigator.platform`.
   - Fix `certController.js` per-row page breaks for long custody tables and consider embedding a Unicode font if Devanagari names are expected.
   - Update `README.md` (fonts, `/mobile` route, honest TSA status), fix `/vite.svg` link in `index.html`, fix `seed.js` linked upload cleanup path, and clean up unused Vite template files & unused imports.
   - Make `extension/popup.js` backend/frontend URLs configurable and load `JetBrains Mono` in `popup.html`.
   - Make hardcoded `dns.setServers` in `backend/src/config/db.js` opt-in via env var.
6. **Add automated tests:**
   - Unit tests for `integrity.js` (hash chain determinism, tamper detection), `whatsappParser.js` (Android/iOS/Web formats, red flags), and `chatDiff.js`.
   - Integration smoke test covering case creation → dual-hash upload (including 409 mismatch) → custody events → verify-chain → tamper → certificate PDF.

---

## 10. QUICK-START SUMMARY FOR ANOTHER AI

```text
Project: Kahani (कहानी) — Electronic Evidence Integrity & Chain-of-Custody Tracker for Indian courts (Section 63 BSA, 2023).
Repo: d:\Kahani (GitHub: Shixit786/Kahani, branch main). Working local demo/prototype; no auth, no tests, not deployed.
Stack: Backend = Node >=18 ESM, Express 4, MongoDB/Mongoose 8, Multer (50MB), pdf-lib, qrcode, dotenv, cors.
       Frontend = React 18, TypeScript 5, Vite 5 (port 5173, proxies /api -> 5050), Tailwind 3 (maroon #3A0A10, cream #EFE7DC, gold #C9A35B), React Router 6, Axios, Lucide, react-hot-toast.
       Extension = Chrome MV3 in /extension (scrapes last 10 WhatsApp Web messages + screenshot -> POST /api/capture).
Core flow: Dual SHA-256 (browser crypto.subtle + server streaming sha256File; 409 guard on mismatch), BNS declaration, IP/UA capture, append-only CustodyEvent hash chain (seqNo, timestampIST, canonical JSON key order, GENESIS='0'*64), file/chain verification, DRAFT Sec 63(4)(c) BSA PDF with QR -> /verify/:id.
Forensics: whatsappParser.js (Android/iOS parsing, line SHA-256, 10 red flags), chatDiff.js (counterpart/re-export diff), corroboration Map -> trustLevel (LOW/MEDIUM/HIGH), Section 94 BNSS KYC/CDR drafts.
Seed: `cd backend && npm run seed` creates "Meena — WhatsApp Threat Case" with master + Rahul counterpart exports.
Run: Backend `cd backend && npm run dev` (5050); Frontend `cd frontend && npm run dev` (5173). Env names in backend/.env: PORT, MONGODB_URI, FRONTEND_URL, DEMO_MODE.
Checks: `npx tsc --noEmit` (frontend) and `node --check` (backend/src/*.js) both pass.
Key known bugs/gaps:
1. backend/src/lib/tsa.js (FreeTSA RFC 3161) is NEVER called anywhere (only seed.js fakes tsaStatus='verified').
2. Chrome extension exports `[time, date]` + bare encryption header, which conflicts with whatsappParser.js's `[date, time]` regex.
3. whatsappParser.js `/\s[apAP][mM]/` matches U+202F, causing false-positive `mixed_unicode_spaces`; empty_file flag uses wrong keys.
4. Diff results are React-state-only (lost on reload; no GET diff endpoint) and wordLevelDiff is index-based (not LCS/Myers).
5. Security debt: CORS allows all origins (server.js ignores FRONTEND_URL), no auth/ObjectId validation, innerHTML XSS in extension/popup.js, /verify exposes storagePath/uploaderIp/userAgent.
6. Minor: Home/Cases `not-italic` overrides italic `<em>`; EvidenceDetail WhatsApp tabs keep old dark CSS; MobileCapture pre-checks BNS declaration; README fonts outdated; index.html references missing /vite.svg; minor unstaged whitespace diff in frontend/src/index.css.
```
