/**
 * Chat Diff Engine
 * Compares two WhatsApp chat exports (original master vs counterpart / re-export).
 * Uses token-level Longest Common Subsequence (LCS) diff with prefix/suffix
 * trimming and a memory guard, plus sender-aware message matching.
 */

const MAX_LCS_CELLS = 40_000; // e.g. 200 x 200 differing middle tokens

function normalizeTime(timeStr = '') {
  return String(timeStr)
    .replace(/[\u202F\u00A0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeSender(senderStr = '') {
  return String(senderStr).replace(/\s+/g, ' ').trim().toLowerCase();
}

function coalesceParts(parts) {
  const merged = [];
  for (const part of parts) {
    if (!part || !part.value) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === part.type) {
      prev.value += part.value;
    } else {
      merged.push({ type: part.type, value: part.value });
    }
  }
  return merged;
}

/**
 * Token-level LCS diff preserving whitespace tokens.
 * Trims common prefix & suffix first to stay fast and low-memory.
 * Falls back cleanly to a coarse replace if the differing middle exceeds MAX_LCS_CELLS.
 *
 * @param {string} oldText
 * @param {string} newText
 * @returns {Array<{ type: 'same' | 'removed' | 'added', value: string }>}
 */
export function wordLevelDiff(oldText = '', newText = '') {
  if (oldText === newText) {
    return oldText ? [{ type: 'same', value: oldText }] : [];
  }

  const oldTokens = String(oldText).split(/(\s+)/).filter((t) => t.length > 0);
  const newTokens = String(newText).split(/(\s+)/).filter((t) => t.length > 0);

  // 1. Trim common prefix
  let prefixLen = 0;
  const minLen = Math.min(oldTokens.length, newTokens.length);
  while (prefixLen < minLen && oldTokens[prefixLen] === newTokens[prefixLen]) {
    prefixLen++;
  }

  // 2. Trim common suffix (without overlapping prefix)
  let oldEnd = oldTokens.length;
  let newEnd = newTokens.length;
  while (
    oldEnd > prefixLen &&
    newEnd > prefixLen &&
    oldTokens[oldEnd - 1] === newTokens[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }

  const prefixParts =
    prefixLen > 0 ? [{ type: 'same', value: oldTokens.slice(0, prefixLen).join('') }] : [];
  const suffixParts =
    oldEnd < oldTokens.length
      ? [{ type: 'same', value: oldTokens.slice(oldEnd).join('') }]
      : [];

  const a = oldTokens.slice(prefixLen, oldEnd);
  const b = newTokens.slice(prefixLen, newEnd);
  const m = a.length;
  const n = b.length;

  let middleParts = [];

  if (m === 0 && n > 0) {
    middleParts = [{ type: 'added', value: b.join('') }];
  } else if (n === 0 && m > 0) {
    middleParts = [{ type: 'removed', value: a.join('') }];
  } else if (m * n > MAX_LCS_CELLS) {
    // Safe fallback guard so extremely long messages never hang or blow memory
    middleParts = [
      { type: 'removed', value: a.join('') },
      { type: 'added', value: b.join('') },
    ];
  } else {
    // Standard bottom-up LCS DP table using compact Uint32Array rows
    const cols = n + 1;
    const dp = new Uint32Array((m + 1) * cols);

    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * cols;
      const nextRowOffset = (i + 1) * cols;
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    // Backtrack to emit minimal diff operations
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        middleParts.push({ type: 'same', value: a[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
        middleParts.push({ type: 'removed', value: a[i] });
        i++;
      } else {
        middleParts.push({ type: 'added', value: b[j] });
        j++;
      }
    }
    while (i < m) {
      middleParts.push({ type: 'removed', value: a[i++] });
    }
    while (j < n) {
      middleParts.push({ type: 'added', value: b[j++] });
    }
  }

  return coalesceParts([...prefixParts, ...middleParts, ...suffixParts]);
}

/**
 * Align and compare original WhatsApp messages against a counterpart/re-export.
 * Matching priority prevents same-timestamp collisions across different senders:
 *   1. Exact lineHash match
 *   2. Same date + normalized time + normalized sender (exact text preferred)
 *   3. Same date + normalized time + exact text (handles renamed contact labels)
 */
export function computeChatDiff(originalMessages, counterpartMessages = []) {
  if (!originalMessages || originalMessages.length === 0) {
    return {
      aligned: (counterpartMessages || []).map((cp) => ({
        status: 'added',
        original: null,
        counterpart: cp,
      })),
      summary: {
        totalOriginal: 0,
        totalCounterpart: counterpartMessages?.length || 0,
        added: counterpartMessages?.length || 0,
        removed: 0,
        modified: 0,
        unchanged: 0,
      },
    };
  }

  const aligned = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let unchangedCount = 0;

  const counterpartMatched = new Set();

  for (let i = 0; i < originalMessages.length; i++) {
    const orig = originalMessages[i];
    const origDate = String(orig.date || '').trim();
    const origTime = normalizeTime(orig.time);
    const origSender = normalizeSender(orig.sender);
    const origTextTrim = String(orig.text || '').trim();

    let matchIdx = -1;
    let exactTextMatch = false;

    // Pass 1: exact lineHash match
    if (orig.lineHash) {
      for (let j = 0; j < counterpartMessages.length; j++) {
        if (counterpartMatched.has(j)) continue;
        if (counterpartMessages[j].lineHash === orig.lineHash) {
          matchIdx = j;
          exactTextMatch = true;
          break;
        }
      }
    }

    // Pass 2: same date + normalized time + normalized sender (prefer exact text)
    if (matchIdx === -1) {
      let fallbackSameSenderIdx = -1;
      for (let j = 0; j < counterpartMessages.length; j++) {
        if (counterpartMatched.has(j)) continue;
        const cp = counterpartMessages[j];
        if (
          String(cp.date || '').trim() === origDate &&
          normalizeTime(cp.time) === origTime &&
          normalizeSender(cp.sender) === origSender
        ) {
          if (String(cp.text || '').trim() === origTextTrim) {
            matchIdx = j;
            exactTextMatch = true;
            break;
          }
          if (fallbackSameSenderIdx === -1) {
            fallbackSameSenderIdx = j;
          }
        }
      }
      if (matchIdx === -1 && fallbackSameSenderIdx !== -1) {
        matchIdx = fallbackSameSenderIdx;
      }
    }

    // Pass 3: same date + normalized time + exact trimmed text (handles contact rename)
    if (matchIdx === -1) {
      for (let j = 0; j < counterpartMessages.length; j++) {
        if (counterpartMatched.has(j)) continue;
        const cp = counterpartMessages[j];
        if (
          String(cp.date || '').trim() === origDate &&
          normalizeTime(cp.time) === origTime &&
          String(cp.text || '').trim() === origTextTrim
        ) {
          matchIdx = j;
          exactTextMatch = true;
          break;
        }
      }
    }

    if (matchIdx !== -1) {
      counterpartMatched.add(matchIdx);
      const cp = counterpartMessages[matchIdx];

      if (exactTextMatch || String(cp.text || '').trim() === origTextTrim) {
        unchangedCount++;
        aligned.push({
          status: 'unchanged',
          original: orig,
          counterpart: cp,
        });
      } else {
        modifiedCount++;
        aligned.push({
          status: 'modified',
          original: orig,
          counterpart: cp,
          diff: wordLevelDiff(orig.text, cp.text),
        });
      }
    } else {
      removedCount++;
      aligned.push({
        status: 'removed',
        original: orig,
        counterpart: null,
      });
    }
  }

  for (let j = 0; j < counterpartMessages.length; j++) {
    if (!counterpartMatched.has(j)) {
      addedCount++;
      aligned.push({
        status: 'added',
        original: null,
        counterpart: counterpartMessages[j],
      });
    }
  }

  return {
    aligned,
    summary: {
      totalOriginal: originalMessages.length,
      totalCounterpart: counterpartMessages.length,
      unchanged: unchangedCount,
      modified: modifiedCount,
      removed: removedCount,
      added: addedCount,
    },
  };
}
