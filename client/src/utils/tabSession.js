const WINDOW_NAME_PREFIX = 'clinic-tab:';
const TAB_ID_HEADER = 'X-Clinic-Tab-Id';

let tabIdPromise;

function newTabId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Secure random number generation is unavailable.');
}

function readOrCreateId() {
  const current = typeof window.name === 'string' ? window.name : '';
  const match = current.match(/^clinic-tab:([0-9a-f-]{36})$/i);
  if (match) return match[1].toLowerCase();
  const id = newTabId();
  window.name = `${WINDOW_NAME_PREFIX}${id}`;
  return id;
}

async function claimUniqueId() {
  let id = readOrCreateId();
  if (typeof BroadcastChannel === 'undefined') return id;
  const channel = new BroadcastChannel('clinic-tab-session-claims');
  const nonce = newTabId();
  let duplicateDetected = false;
  channel.onmessage = (event) => {
    const message = event.data;
    if (message?.type === 'probe' && message.id === id && message.nonce !== nonce) {
      channel.postMessage({ type: 'claimed', id, nonce: message.nonce });
    } else if (message?.type === 'claimed' && message.nonce === nonce) {
      duplicateDetected = true;
    }
  };
  channel.postMessage({ type: 'probe', id, nonce });
  await new Promise((resolve) => setTimeout(resolve, 120));
  if (duplicateDetected) {
    id = newTabId();
    window.name = `${WINDOW_NAME_PREFIX}${id}`;
  }
  channel.close();
  return id;
}

export function getTabSessionId() {
  if (!tabIdPromise) tabIdPromise = claimUniqueId();
  return tabIdPromise;
}

export async function getTabSessionHeaders() {
  return { [TAB_ID_HEADER]: await getTabSessionId() };
}
