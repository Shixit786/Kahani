// Kahani Capture - Extension Popup Logic

const BACKEND_URL = 'http://localhost:5050';
const FRONTEND_URL = 'http://localhost:5173';

async function computeSha256(str) {
  const enc = new TextEncoder();
  const buffer = enc.encode(str);
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

document.addEventListener('DOMContentLoaded', async () => {
  const caseSelect = document.getElementById('caseSelect');
  const capturedByInput = document.getElementById('capturedBy');
  const captureBtn = document.getElementById('captureBtn');
  const statusEl = document.getElementById('status');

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

  // Load active cases
  try {
    const res = await fetch(`${BACKEND_URL}/api/cases`);
    const cases = await res.json();
    caseSelect.innerHTML = '';
    if (cases && cases.length > 0) {
      cases.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c._id;
        opt.textContent = `${c.title} (${c.partyName})`;
        caseSelect.appendChild(opt);
      });
    } else {
      caseSelect.innerHTML = '<option value="">No cases created yet</option>';
    }
  } catch (err) {
    caseSelect.innerHTML = '<option value="">Error connecting to backend</option>';
  }

  captureBtn.addEventListener('click', async () => {
    const caseId = caseSelect.value;
    const capturedBy = capturedByInput.value.trim() || 'Investigator';

    if (!caseId) {
      showStatus('Please select a case matter first.', 'error');
      return;
    }

    captureBtn.disabled = true;
    captureBtn.textContent = 'Inspecting open WhatsApp chat...';

    try {
      // Query active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.url || !tab.url.includes('web.whatsapp.com')) {
        showStatus('Please switch to an active web.whatsapp.com tab.', 'error');
        captureBtn.disabled = false;
        captureBtn.textContent = 'Capture Last 10 Messages';
        return;
      }

      // Execute extraction content script
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractWhatsAppChat,
      });

      const extracted = results?.[0]?.result;
      if (!extracted || !extracted.success) {
        showStatus(extracted?.error || 'Open a chat first', 'error');
        captureBtn.disabled = false;
        captureBtn.textContent = 'Capture Last 10 Messages';
        return;
      }

      // Capture screenshot of visible tab
      let screenshotBase64 = null;
      try {
        screenshotBase64 = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      } catch (e) {
        console.warn('Screenshot capture skipped:', e);
      }

      // Compute client SHA-256
      const clientSha256 = await computeSha256(extracted.txtContent);

      captureBtn.textContent = 'Sealing hash on server...';

      // POST to backend capture API
      const response = await fetch(`${BACKEND_URL}/api/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId,
          chatName: extracted.chatName,
          messages: extracted.messages,
          txtContent: extracted.txtContent,
          clientSha256,
          screenshotBase64,
          capturedBy,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Server rejected capture');
      }

      const shortHash = `${data.sha256.slice(0, 8)}…${data.sha256.slice(-8)}`;
      const evidenceUrl = `${FRONTEND_URL}/evidence/${encodeURIComponent(data.textEvidenceId)}`;

      // Build status UI using safe DOM APIs (prevents XSS from chat names/messages)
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
    // 1. Locate chat title in header
    const headerEl = document.querySelector('header span[title]') || document.querySelector('#main header span[dir="auto"]');
    const chatName = headerEl ? headerEl.getAttribute('title') || headerEl.textContent.trim() : 'WhatsApp Chat';

    // 2. Select last 10 messages with [data-pre-plain-text]
    const messageContainers = Array.from(document.querySelectorAll('[data-pre-plain-text]'));
    if (messageContainers.length === 0) {
      return { success: false, error: 'Open a chat first' };
    }

    const last10 = messageContainers.slice(-10);
    const messages = [];
    const txtLines = [
      `Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.`,
    ];

    function normalizeWebHeader(preText) {
      // WhatsApp Web data-pre-plain-text typically uses "[time, date] Sender: "
      // Convert to standard WhatsApp bracketed "[date, time] Sender: " format.
      const m = preText.match(
        /^\[(\d{1,2}:\d{2}(?::\d{2})?(?:[ \u202F\u00A0]?[apAP][mM])?),[ \u00A0]+(\d{1,2}\/\d{1,2}\/\d{2,4})\][ \u00A0]+(.*)$/
      );
      if (m) {
        const time = m[1].replace(/[\u202F\u00A0]/g, ' ').trim();
        const date = m[2].trim();
        const senderPrefix = m[3];
        return `[${date}, ${time}] ${senderPrefix}`;
      }
      // Already in "[date, time]" or unrecognized format — normalize timestamp NBSP if present
      return preText.replace(/[\u202F\u00A0]/g, ' ');
    }

    last10.forEach((el) => {
      const preText = el.getAttribute('data-pre-plain-text') || '';
      const normalizedHeader = normalizeWebHeader(preText);
      const textSpan = el.querySelector('.selectable-text') || el;
      const text = textSpan.textContent.trim();

      // Standard export format: [date, time] Sender: Text
      txtLines.push(`${normalizedHeader}${text}`);
      messages.push({
        header: normalizedHeader,
        text,
      });
    });

    const txtContent = txtLines.join('\n');
    return {
      success: true,
      chatName,
      messages,
      txtContent,
    };
  } catch (e) {
    return { success: false, error: e.message || 'Failed to scrape chat elements' };
  }
}
