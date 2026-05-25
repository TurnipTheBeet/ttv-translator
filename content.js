// Content script: observes Twitch chat, extracts translatable text,
// skips emote words, displays translations inline.

const QUEUE_DELAY_MS = 120;   // ms between translation requests (rate limiting)
const EMOTE_DELAY_MS = 60;    // wait for 7TV/BTTV extensions to render emotes first
const CACHE_LIMIT = 1000;
const MIN_TEXT_LEN = 3;

let enabled = true;
let emotes = new Set();
let cache = new Map();  // original text -> { translated, lang } | null (null = was English)
let queue = [];
let processing = false;
let chatObserver = null;
let currentChannel = '';

// Boot
(async () => {
  const stored = await chrome.storage.local.get(['enabled']);
  enabled = stored.enabled !== false;
  currentChannel = getChannel();
  await loadEmotes(getTwitchChannelId());
  if (enabled) scheduleObserverAttach();
  watchNavigation();
})();

chrome.storage.onChanged.addListener(changes => {
  if ('enabled' in changes) {
    enabled = changes.enabled.newValue;
    enabled ? scheduleObserverAttach() : stopObserver();
  }
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function getChannel() {
  return location.pathname.split('/')[1]?.toLowerCase() || '';
}

// Try to find the numeric Twitch user ID embedded in the page.
// Twitch stores it in a meta tag, data attributes, or React props.
function getTwitchChannelId() {
  // Modern Twitch sets data-a-user on the player/chat root elements
  const el = document.querySelector('[data-a-user]');
  if (el) return el.dataset.aUser; // this is usually the username, not ID

  // Try to extract from the page's JSON data blobs
  const scripts = document.querySelectorAll('script[type="application/json"]');
  for (const s of scripts) {
    const m = s.textContent.match(/"channelID":"(\d+)"/);
    if (m) return m[1];
  }
  return null;
}

async function loadEmotes(channelId) {
  const res = await chrome.runtime.sendMessage({ type: 'FETCH_EMOTES', channelId });
  if (res?.success && res.emotes) emotes = new Set(res.emotes);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ── Navigation (Twitch is a SPA) ─────────────────────────────────────────────

function watchNavigation() {
  let lastPath = location.pathname;
  new MutationObserver(() => {
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    const ch = getChannel();
    if (ch === currentChannel) return;
    currentChannel = ch;
    stopObserver();
    if (enabled) scheduleObserverAttach(1800);
    // Reload emotes for new channel
    loadEmotes(getTwitchChannelId());
  }).observe(document.body, { childList: true, subtree: true });
}

// ── Chat observer ─────────────────────────────────────────────────────────────

function getChatContainer() {
  return (
    document.querySelector('.chat-scrollable-area__message-container') ||
    document.querySelector('[data-a-target="chat-list--default"]') ||
    document.querySelector('.chat-room__content .simplebar-scroll-content > div > div')
  );
}

function scheduleObserverAttach(delayMs = 0) {
  setTimeout(attachObserver, delayMs);
}

function attachObserver() {
  stopObserver();
  const container = getChatContainer();
  if (!container) {
    setTimeout(attachObserver, 1500);
    return;
  }

  chatObserver = new MutationObserver(mutations => {
    for (const mut of mutations) {
      for (const node of mut.addedNodes) {
        if (node.nodeType === 1) enqueueNode(node);
      }
    }
  });
  chatObserver.observe(container, { childList: true, subtree: true });
}

function stopObserver() {
  chatObserver?.disconnect();
  chatObserver = null;
  document.querySelectorAll('.ttv-tr').forEach(el => el.remove());
}

// ── Message processing ────────────────────────────────────────────────────────

function enqueueNode(node) {
  const el = node.matches?.('.chat-line__message')
    ? node
    : node.querySelector?.('.chat-line__message');
  if (!el || el.dataset.ttvDone) return;
  el.dataset.ttvDone = '1';

  // Small delay lets 7TV/BTTV extensions render their emotes as <img> first,
  // so we don't accidentally try to translate emote text that's about to become an image.
  setTimeout(() => {
    queue.push(el);
    if (!processing) processQueue();
  }, EMOTE_DELAY_MS);
}

async function processQueue() {
  processing = true;
  while (queue.length > 0) {
    const el = queue.shift();
    if (el.isConnected) await processMessage(el);
    if (queue.length > 0) await sleep(QUEUE_DELAY_MS);
  }
  processing = false;
}

async function processMessage(el) {
  const text = extractText(el);
  if (!text || text.length < MIN_TEXT_LEN) return;

  if (cache.has(text)) {
    const hit = cache.get(text);
    if (hit) showTranslation(el, hit.translated, hit.lang);
    return;
  }

  const res = await chrome.runtime.sendMessage({ type: 'TRANSLATE', text });
  if (!res?.success) return;

  const isEnglish = res.lang === 'en' || res.lang === 'und' || res.translated === text;
  const entry = isEnglish ? null : { translated: res.translated, lang: res.lang };

  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(text, entry);

  if (entry) showTranslation(el, entry.translated, entry.lang);
}

// ── Text extraction ───────────────────────────────────────────────────────────

function extractText(el) {
  // Prefer Twitch's .text-fragment spans — these are only the raw chat text,
  // excluding username, badges, and already-rendered emote images.
  const fragments = el.querySelectorAll('.text-fragment');
  if (fragments.length > 0) {
    return filterEmotes(
      [...fragments].map(f => f.textContent).join(' ')
    );
  }

  // Fallback: walk the message body tree, collecting text nodes only,
  // skipping <img> elements (rendered emotes) and their containers.
  const body =
    el.querySelector('.message') ||
    el.querySelector('[data-a-target="chat-line-message-body"]') ||
    el;

  const words = [];
  walkTextNodes(body, words);
  return filterEmotes(words.join(' '));
}

function walkTextNodes(node, out) {
  if (node.nodeType === 3) {
    const t = node.textContent.trim();
    if (t) out.push(...t.split(/\s+/));
    return;
  }
  if (node.nodeType !== 1) return;

  const tag = node.tagName;
  if (tag === 'IMG') return;
  // Skip emote wrapper elements
  if (
    node.classList?.contains('chat-image') ||
    node.classList?.contains('emoticon-set') ||
    node.dataset?.testSelector === 'emote-button' ||
    node.dataset?.a === 'emote-name'
  ) return;

  for (const child of node.childNodes) walkTextNodes(child, out);
}

function filterEmotes(rawText) {
  return rawText
    .split(/\s+/)
    .filter(w => w && !emotes.has(w))
    .join(' ')
    .trim();
}

// ── Display ───────────────────────────────────────────────────────────────────

function showTranslation(el, translated, lang) {
  el.querySelector('.ttv-tr')?.remove();

  const wrap = document.createElement('span');
  wrap.className = 'ttv-tr';

  const badge = document.createElement('span');
  badge.className = 'ttv-badge';
  badge.textContent = lang.toUpperCase();

  wrap.appendChild(badge);
  wrap.appendChild(document.createTextNode(' ' + translated));

  const body =
    el.querySelector('.message') ||
    el.querySelector('[data-a-target="chat-line-message-body"]') ||
    el;
  body.appendChild(wrap);
}
