import axios from 'axios'

const TOKEN_STORAGE_KEY = 'kahani_token'
const USER_STORAGE_KEY = 'kahani_user'

export interface AuthUser {
  id: string
  name: string
  email: string
  role: 'investigating_officer' | 'submitter' | 'viewer'
  badgeOrOrg?: string
  createdAt?: string
}

export const getStoredToken = (): string | null => localStorage.getItem(TOKEN_STORAGE_KEY)

export const getStoredUser = (): AuthUser | null => {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as AuthUser) : null
  } catch {
    return null
  }
}

export const setStoredAuth = (token: string, user: AuthUser) => {
  localStorage.setItem(TOKEN_STORAGE_KEY, token)
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user))
  window.dispatchEvent(new Event('kahani:auth-changed'))
}

export const clearStoredAuth = () => {
  localStorage.removeItem(TOKEN_STORAGE_KEY)
  localStorage.removeItem(USER_STORAGE_KEY)
  window.dispatchEvent(new Event('kahani:auth-changed'))
}

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const token = getStoredToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl: string = error.config?.url || ''
    if (
      error.response?.status === 401 &&
      !reqUrl.includes('/auth/login') &&
      !reqUrl.includes('/auth/register')
    ) {
      clearStoredAuth()
    }
    return Promise.reject(error)
  }
)

// ── Auth ──────────────────────────────────────────────────────────────────────

export const loginUser = (payload: { email: string; password: string }) =>
  api.post<{ token: string; user: AuthUser }>('/auth/login', payload).then((r) => r.data)

export const registerUser = (payload: {
  name: string
  email: string
  password: string
  badgeOrOrg?: string
}) => api.post<{ token: string; user: AuthUser }>('/auth/register', payload).then((r) => r.data)

export const getMe = () =>
  api.get<{ user: AuthUser }>('/auth/me').then((r) => r.data.user)

export const downloadCertificateBlob = async (evidenceId: string) => {
  const res = await api.get<Blob>(`/evidence/${evidenceId}/certificate`, {
    responseType: 'blob',
  })
  const blobUrl = URL.createObjectURL(res.data)
  window.open(blobUrl, '_blank', 'noopener,noreferrer')
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Case {
  _id: string
  title: string
  description: string
  partyName: string
  partyAddress: string
  createdAt: string
  updatedAt: string
  evidenceCount?: number
}

export interface Evidence {
  _id: string
  caseId: string
  filename: string
  sizeBytes: number
  mimeType: string
  sha256: string
  clientSha256: string | null
  deviceType: 'Computer' | 'Mobile' | 'Flash Drive' | 'Cloud' | 'Other'
  makeModel: string
  serialNo: string
  deviceId: string
  notes: string
  uploadedBy: string
  storagePath: string
  trustLevel?: 'LOW' | 'MEDIUM' | 'HIGH'
  chatEntryName?: string | null
  attachments?: ZipAttachment[]
  counterpartDiff?: PersistedCounterpartDiff | null
  createdAt: string
  updatedAt: string
}

export interface ZipAttachment {
  filename: string
  sizeBytes: number
  mimeType: string
  extension: string
  sha256: string
}

export interface PersistedCounterpartDiff {
  comparedAt: string | null
  kind: 'counterpart' | 'reexport'
  counterpartEvidenceId: string | null
  counterpartFilename: string
  summary: ChatDiffResult['summary']
  aligned: AlignedDiffItem[]
}

export interface CustodyEvent {
  _id: string
  evidenceId: string
  seqNo: number
  action: string
  actor: string
  actorRole: 'Party' | 'Lawyer' | 'Expert' | 'Court'
  details: string
  timestampIST: string
  prevHash: string
  entryHash: string
}

export interface VerifyFileResult {
  match: boolean
  originalHash: string
  currentHash: string
}

export interface VerifyChainResult {
  ok: boolean
  brokenAt: number | null
  reason: string | null
}

export interface CreateCasePayload {
  title: string
  description?: string
  partyName: string
  partyAddress?: string
}

export interface AddEventPayload {
  action: string
  actor: string
  actorRole: 'Party' | 'Lawyer' | 'Expert' | 'Court'
  details?: string
}

// ── Cases ─────────────────────────────────────────────────────────────────────

export const getCases = () =>
  api.get<Case[]>('/cases').then((r) => r.data)

export const createCase = (payload: CreateCasePayload) =>
  api.post<Case>('/cases', payload).then((r) => r.data)

export const getCaseById = (id: string) =>
  api.get<Case & { evidence: Evidence[] }>(`/cases/${id}`).then((r) => r.data)

// ── Evidence ──────────────────────────────────────────────────────────────────

export const uploadEvidence = (caseId: string, formData: FormData) =>
  api
    .post<{ evidence: Evidence; lockedAtIST: string }>(
      `/cases/${caseId}/evidence`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    )
    .then((r) => r.data)

export const getEvidenceById = (id: string) =>
  api
    .get<{ evidence: Evidence; custodyChain: CustodyEvent[] }>(`/evidence/${id}`)
    .then((r) => r.data)

// ── Custody events ────────────────────────────────────────────────────────────

export const addCustodyEvent = (evidenceId: string, payload: AddEventPayload) =>
  api.post<CustodyEvent>(`/evidence/${evidenceId}/events`, payload).then((r) => r.data)

// ── Verify ────────────────────────────────────────────────────────────────────

export const verifyFile = (evidenceId: string, formData: FormData) =>
  api
    .post<VerifyFileResult>(`/evidence/${evidenceId}/verify-file`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data)

export const verifyChain = (evidenceId: string) =>
  api.get<VerifyChainResult>(`/evidence/${evidenceId}/verify-chain`).then((r) => r.data)

// ── Certificate ───────────────────────────────────────────────────────────────

export const getCertificateUrl = (evidenceId: string) =>
  `/api/evidence/${evidenceId}/certificate`

// ── Demo ──────────────────────────────────────────────────────────────────────

export const demoTamper = (evidenceId: string) =>
  api.post(`/demo/tamper/${evidenceId}`).then((r) => r.data)

// ── Forensics & WhatsApp Analysis (Phase 4, 5, 7) ───────────────────────────

export interface ChatMessage {
  lineIndex: number
  date: string
  time: string
  sender: string
  text: string
  type: 'message' | 'media' | 'deleted' | 'edited' | 'location' | 'system'
  lineHash: string
}

export interface RedFlag {
  id: string
  severity: 'HIGH' | 'MEDIUM' | 'LOW'
  title: string
  description: string
}

export interface SenderInfo {
  label: string
  phoneNumber: string
  source: 'in-file' | 'user-entered'
  screenshotEvidenceId?: string | null
}

export interface CorroborationItem {
  status: 'pending' | 'done' | 'failed'
  by: string
  at: string
  note: string
}

export interface AnalysisResult {
  messages: ChatMessage[]
  redFlags: RedFlag[]
  senders: SenderInfo[]
  deletions: number
  edits: number
  systemEvents: number
  trustLevel: 'LOW' | 'MEDIUM' | 'HIGH'
  corroboration: Record<string, CorroborationItem>
  senderMap?: SenderInfo[]
  chatEntryName?: string | null
  attachments?: ZipAttachment[]
}

export interface DiffPart {
  type: 'same' | 'added' | 'removed'
  value: string
}

export interface AlignedDiffItem {
  status: 'unchanged' | 'modified' | 'added' | 'removed'
  original: ChatMessage | null
  counterpart: ChatMessage | null
  diff?: DiffPart[]
}

export interface ChatDiffResult {
  aligned: AlignedDiffItem[]
  summary: {
    totalOriginal: number
    totalCounterpart: number
    unchanged: number
    modified: number
    removed: number
    added: number
  }
}

export const getAnalysis = (evidenceId: string) =>
  api.get<AnalysisResult>(`/evidence/${evidenceId}/analysis`).then((r) => r.data)

export const updateSenderMap = (
  evidenceId: string,
  payload: { label: string; phoneNumber: string; source?: string; actor?: string }
) => api.post(`/evidence/${evidenceId}/sender-map`, payload).then((r) => r.data)

export const updateCorroboration = (
  evidenceId: string,
  item: string,
  payload: { status: 'pending' | 'done' | 'failed'; by?: string; note?: string }
) => api.post(`/evidence/${evidenceId}/corroboration/${item}`, payload).then((r) => r.data)

export const uploadCounterpart = (evidenceId: string, formData: FormData) =>
  api
    .post<{
      evidence: Evidence
      diff: ChatDiffResult
      counterpartDiff?: PersistedCounterpartDiff
      trustLevel: 'LOW' | 'MEDIUM' | 'HIGH'
    }>(
      `/evidence/${evidenceId}/counterpart`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    )
    .then((r) => r.data)

export const uploadReexport = (evidenceId: string, formData: FormData) =>
  api
    .post<{
      evidence: Evidence
      diff: ChatDiffResult
      counterpartDiff?: PersistedCounterpartDiff
      trustLevel: 'LOW' | 'MEDIUM' | 'HIGH'
    }>(
      `/evidence/${evidenceId}/reexport`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    )
    .then((r) => r.data)

export const getLegalRequestDraft = (evidenceId: string, type: 'kyc' | 'cdr') =>
  api.get<string>(`/evidence/${evidenceId}/legal-request?type=${type}`).then((r) => r.data)

export interface PublicVerifyResponse {
  evidence: {
    _id: string
    caseId: string
    caseTitle: string | null
    filename: string
    sizeBytes: number
    mimeType: string
    sha256: string
    deviceType: Evidence['deviceType']
    trustLevel: 'LOW' | 'MEDIUM' | 'HIGH'
    createdAt: string
  }
  chain: {
    ok: boolean
    brokenAt: number | null
    reason: string | null
    eventCount: number
  }
  tsa: {
    sha256: string
    tsaStatus: 'pending' | 'verified' | 'failed' | string
    tsaTime: string | null
    tsaProvider: string | null
    hasToken: boolean
    tsaToken: string | null
    tsaError: string | null
  }
}

export const getPublicVerify = (evidenceId: string) =>
  api.get<PublicVerifyResponse>(`/verify/${evidenceId}`).then((r) => r.data)

export const getTsr = (evidenceId: string) =>
  api
    .get<{
      sha256: string
      tsaToken: string | null
      tsaTime: string | null
      tsaStatus: 'pending' | 'verified' | 'failed' | string
      tsaProvider?: string | null
      tsaError?: string | null
    }>(`/evidence/${evidenceId}/tsr`)
    .then((r) => r.data)

export const retryTsa = (evidenceId: string) =>
  api
    .post<{
      sha256: string
      tsaToken: string | null
      tsaTime: string | null
      tsaStatus: 'pending' | 'verified' | 'failed' | string
      tsaProvider?: string | null
      tsaError?: string | null
    }>(`/evidence/${evidenceId}/tsa/retry`)
    .then((r) => r.data)

// ── Health ────────────────────────────────────────────────────────────────────

export const health = () => api.get<{ ok: boolean }>('/health').then((r) => r.data)

export default api
