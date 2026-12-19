// Kahani Capture - Extension Popup Logic (JWT Authenticated)

const BACKEND_URL = 'http://localhost:5050';
const FRONTEND_URL = 'http://localhost:5173';
const AUTH_STORAGE_KEY = 'kahani_ext_auth';

async function computeSha256(str) {
  const enc = new TextEncoder();
  const buffer = enc.encode(str);
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Storage helpers: chrome.storage.local with localStorage fallback
async function getStoredAuth() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get(AUTH_STORAGE_KEY);
      return result?.[AUTH_STORAGE_KEY] || null;
    }
  } catch {
    // Fall back to localStorage
  }
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function setStoredAuth(auth) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: auth });
      return;
    }
  } catch {
    // Fall back to localStorage
  }
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
}

async function clearStoredAuth() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove(AUTH_STORAGE_KEY);
      return;
    }
  } catch {
    // Fall back to localStorage
  }
  localStorage.removeItem(AUTH_STORAGE_KEY);
}

function setSelectMessage(selectEl, message) {
  selectEl.textContent = '';
  const opt = document.createElement('option');
  opt.value = '';
  opt.textContent = message;
  selectEl.appendChild(opt);
}

document.addEventListener('DOMContentLoaded', async () => {
  const loginSection = document.getElementById('loginSection');
  const captureSection = document.getElementById('captureSection');
  const loginForm = document.getElementById('loginForm');
  const emailInput = document.getElementById('emailInput');
  const passwordInput = document.getElementById('passwordInput');
  const loginBtn = document.getElementById('loginBtn');
  const userLabel = document.getElementById('userLabel');
  const logoutBtn = document.getElementById('logoutBtn');
  const caseSelect = document.getElementById('caseSelect');
  const captureBtn = document.getElementById('captureBtn');
  const statusEl = document.getElementById('status');

  let currentAuth = null;

  function clearStatus() {
    statusEl.style.display = 'none';
    statusEl.textContent = '';
  }

  function showStatus(text, type = 'success', nodes = null) {
    statusEl.className = type === 'success' ? 'status-success' : 'status-error';
    statusEl.textContent = '';
    if (Array.isArray(nodes)) {
      nodes.forEach((node) => statusEl.appendChild(node));
    } else {
      statusEl.textContent = text;
    }
    statusEl.style.display = 'block';
  }

  function showLoginView(message = '') {
    currentAuth = null;
    captureSection.classList.add('hidden');
    loginSection.classList.remove('hidden');
    if (message) {
      showStatus(message, 'error');
    } else {
      clearStatus();
    }
  }

  function showCaptureView(auth) {
    currentAuth = auth;
    const roleShort = auth.user?.role === 'investigating_officer'
      ? 'Officer'
      : auth.user?.role === 'viewer'
      ? 'Viewer'
      : 'Submitter';
    userLabel.textContent = `${auth.user?.name || 'Account'} (${roleShort})`;
    loginSection.classList.add('hidden');
    captureSection.classList.remove('hidden');
  }

  async function handleUnauthorized(msg = 'Session expired. Please sign in again.') {
    await clearStoredAuth();
    showLoginView(msg);
  }

  async function loadCases() {
    if (!currentAuth?.token) {
      showLoginView();
      return;
    }
    setSelectMessage(caseSelect, 'Loading active cases...');
    try {
      const res = await fetch(`${BACKEND_URL}/api/cases`, {
        headers: { Authorization: `Bearer ${currentAuth.token}` },
      });

      if (res.status === 401) {
        await handleUnauthorized();
        return;
      }

      if (!res.ok) {
        setSelectMessage(caseSelect, 'Unable to load cases');
        return;
      }

      const cases = await res.json();
      caseSelect.textContent = '';
      if (Array.isArray(cases) && cases.length > 0) {
        cases.forEach((c) => {
          const opt = document.createElement('option');
          opt.value = c._id;
          opt.textContent = `${c.title} (${c.partyName})`;
          caseSelect.appendChild(opt);
        });
      } else {
        setSelectMessage(caseSelect, 'No cases created yet');
      }
    } catch {
      setSelectMessage(caseSelect, 'Error connecting to backend');
    }
  }

  // Initial session check
  const saved = await getStoredAuth();
  if (saved?.token) {
    showCaptureView(saved);
    await loadCases();
  } else {
    showLoginView();
  }

  // Login handler
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) return;

    loginBtn.disabled = true;
    loginBtn.textContent = 'Signing in...';
    clearStatus();

    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Sign in failed');
      }

      const auth = { token: data.token, user: data.user };
      await setStoredAuth(auth);
      passwordInput.value = '';
      showCaptureView(auth);
      await loadCases();
    } catch (err) {
      showStatus(err.message || 'Sign in failed', 'error');
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Sign In';
    }
  });

  // Logout handler
  logoutBtn.addEventListener('click', async () => {
    await clearStoredAuth();
    showLoginView();
  });

  // Capture handler
  captureBtn.addEventListener('click', async () => {
    if (!currentAuth?.token) {
      showLoginView('Please sign in first.');
      return;
    }

    const caseId = caseSelect.value;
    if (!caseId) {
      showStatus('Please select a case matter first.', 'error');
      return;
    }

    captureBtn.disabled = true;
    captureBtn.textContent = 'Inspecting open WhatsApp chat...';

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.url || !tab.url.includes('web.whatsapp.com')) {
        showStatus('Please switch to an active web.whatsapp.com tab.', 'error');
        return;
      }

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractWhatsAppChat,
      });

      const extracted = results?.[0]?.result;
      if (!extracted || !extracted.success) {
        showStatus(extracted?.error || 'Open a chat first', 'error');
        return;
      }

      let screenshotBase64 = null;
      try {
        screenshotBase64 = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      } catch (e) {
        console.warn('Screenshot capture skipped:', e);
      }

      const clientSha256 = await computeSha256(extracted.txtContent);
      captureBtn.textContent = 'Sealing hash on server...';

      const response = await fetch(`${BACKEND_URL}/api/capture`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${currentAuth.token}`,
        },
        body: JSON.stringify({
          caseId,
          chatName: extracted.chatName,
          messages: extracted.messages,
          txtContent: extracted.txtContent,
          clientSha256,
          screenshotBase64,
        }),
      });

      if (response.status === 401) {
        await handleUnauthorized();
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Server rejected capture');
      }

      const shortHash = `${data.sha256.slice(0, 8)}…${data.sha256.slice(-8)}`;
      const evidenceUrl = `${FRONTEND_URL}/evidence/${encodeURIComponent(data.textEvidenceId)}`;

      // Safe DOM creation (prevents XSS from chat names/messages)
      const heading = document.createElement('strong');
      heading.textContent = 'Captured & hash locked ✓';

      const chatLine = document.createElement('div');
      chatLine.textContent = `Chat: ${extracted.chatName}`;

      const timeLine = document.createElement('div');
      timeLine.textContent = `IST Time: ${data.lockedAtIST}`;

      const hashBox = document.createElement('div');
      hashBox.className = 'hash-val';
      hashBox.textContent = `SHA-256: ${shortHash}`;

      const link = document.createElement('a');
      link.className = 'link';
      link.href = evidenceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open Evidence Record →';

      showStatus('', 'success', [heading, chatLine, timeLine, hashBox, link]);
    } catch (err) {
      showStatus(err.message || 'Capture failed', 'error');
    } finally {
      captureBtn.disabled = false;
      captureBtn.textContent = 'Capture Last 10 Messages';
    }
  });
});

// Function injected into web.whatsapp.com to scrape chat
function extractWhatsAppChat() {
  try {
    const headerEl =
      document.querySelector('header span[title]') ||
      document.querySelector('#main header span[dir="auto"]');
    const chatName = headerEl
      ? headerEl.getAttribute('title') || headerEl.textContent.trim()
      : 'WhatsApp Chat';

    const messageContainers = Array.from(document.querySelectorAll('[data-pre-plain-text]'));
    if (messageContainers.length === 0) {
      return { success: false, error: 'Open a chat first' };
    }

    const last10 = messageContainers.slice(-10);
    const messages = [];
    const txtLines = [
      'Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
    ];

    function normalizeWebHeader(preText) {
      const m = preText.match(
        /^\[(\d{1,2}:\d{2}(?::\d{2})?(?:[ \u202F\u00A0]?[apAP][mM])?),[ \u00A0]+(\d{1,2}\/\d{1,2}\/\d{2,4})\][ \u00A0]+(.*)$/
      );
      if (m) {
        const time = m[1].replace(/[\u202F\u00A0]/g, ' ').trim();
        const date = m[2].trim();
        const senderPrefix = m[3];
        return `[${date}, ${time}] ${senderPrefix}`;
      }
      return preText.replace(/[\u202F\u00A0]/g, ' ');
    }

    last10.forEach((el) => {
      const preText = el.getAttribute('data-pre-plain-text') || '';
      const normalizedHeader = normalizeWebHeader(preText);
      const textSpan = el.querySelector('.selectable-text') || el;
      const text = textSpan.textContent.trim();

      txtLines.push(`${normalizedHeader}${text}`);
      messages.push({ header: normalizedHeader, text });
    });

    return {
      success: true,
      chatName,
      messages,
      txtContent: txtLines.join('\n'),
    };
  } catch (e) {
    return { success: false, error: e.message || 'Failed to scrape chat elements' };
  }
}
