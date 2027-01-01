const WINDOW_NAME_PREFIX = 'clinic-tab:';
const TAB_ID_HEADER = 'X-Clinic-Tab-Id';

let tabIdPromise;
let claimChannel = null;
let currentTabId = null;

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

function ensureChannel() {
  if (claimChannel) return claimChannel;
  claimChannel = new BroadcastChannel('clinic-tab-session-claims');
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      if (claimChannel) {
        claimChannel.close();
        claimChannel = null;
      }
    }, { once: true });
  }
  return claimChannel;
}

async function claimUniqueId() {
  let id = readOrCreateId();
  currentTabId = id;
  if (typeof BroadcastChannel === 'undefined') return id;
  const channel = ensureChannel();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const nonce = newTabId();
    let duplicateDetected = false;
    channel.onmessage = (event) => {
      const message = event.data;
      if (message?.type === 'probe' && message.id === currentTabId && message.nonce !== nonce) {
        channel.postMessage({ type: 'claimed', id: currentTabId, nonce: message.nonce });
      } else if (message?.type === 'claimed' && message.nonce === nonce) {
        duplicateDetected = true;
      }
    };
    channel.postMessage({ type: 'probe', id, nonce });
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (!duplicateDetected) break;
    id = newTabId();
    currentTabId = id;
    window.name = `${WINDOW_NAME_PREFIX}${id}`;
  }
  // Keep listener open for the lifetime of the tab so future duplicates rotate their ID.
  channel.onmessage = (event) => {
    const message = event.data;
    if (message?.type === 'probe' && message.id === currentTabId) {
      channel.postMessage({ type: 'claimed', id: currentTabId, nonce: message.nonce });
    }
  };
  return id;
}

export function getTabSessionId() {
  if (!tabIdPromise) tabIdPromise = claimUniqueId();
  return tabIdPromise;
}

export async function getTabSessionHeaders() {
  return { [TAB_ID_HEADER]: await getTabSessionId() };
}
