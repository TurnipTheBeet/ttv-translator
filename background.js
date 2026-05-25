// Service worker: handles translation API calls and emote list fetching
// Runs in background to avoid CORS issues from content scripts

const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const SEVENTV_GLOBAL_URL = 'https://7tv.io/v3/emote-sets/global';
const SEVENTV_USER_URL = 'https://7tv.io/v3/users/twitch/';
const BTTV_GLOBAL_URL = 'https://api.betterttv.net/3/cached/emotes/global';
const BTTV_CHANNEL_URL = 'https://api.betterttv.net/3/cached/users/twitch/';

const EMOTE_TTL = 10 * 60 * 1000; // 10 minutes

// Emote cache: channelId -> { emotes: string[], at: number }
const emoteCache = new Map();

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'TRANSLATE') {
    doTranslate(msg.text)
      .then(reply)
      .catch(() => reply({ success: false }));
    return true;
  }

  if (msg.type === 'FETCH_EMOTES') {
    doFetchEmotes(msg.channelId)
      .then(reply)
      .catch(() => reply({ success: true, emotes: [] }));
    return true;
  }
});

async function doTranslate(text) {
  const url =
    `${TRANSLATE_URL}?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(text)}`;
  const r = await fetch(url);
  if (!r.ok) return { success: false };

  const d = await r.json();
  // d[0] = [[translated_chunk, original_chunk, ...], ...]
  // d[2] = detected source language code
  const translated = (d[0] || []).map(c => c[0] || '').join('').trim();
  const lang = d[2] || 'und';
  return { success: true, translated, lang };
}

async function doFetchEmotes(channelId) {
  const key = channelId || '__global__';
  const hit = emoteCache.get(key);
  if (hit && Date.now() - hit.at < EMOTE_TTL) {
    return { success: true, emotes: hit.emotes };
  }

  const names = new Set();

  // 7TV global emote set
  try {
    const r = await fetch(SEVENTV_GLOBAL_URL);
    if (r.ok) {
      const d = await r.json();
      (d.emotes || []).forEach(e => names.add(e.name));
    }
  } catch {}

  // BTTV global emotes
  try {
    const r = await fetch(BTTV_GLOBAL_URL);
    if (r.ok) {
      const d = await r.json();
      d.forEach(e => names.add(e.code));
    }
  } catch {}

  // Channel-specific emotes (requires Twitch numeric user ID)
  if (channelId) {
    // 7TV channel emotes
    try {
      const r = await fetch(SEVENTV_USER_URL + channelId);
      if (r.ok) {
        const d = await r.json();
        (d.emote_set?.emotes || []).forEach(e => names.add(e.name));
      }
    } catch {}

    // BTTV channel emotes
    try {
      const r = await fetch(BTTV_CHANNEL_URL + channelId);
      if (r.ok) {
        const d = await r.json();
        (d.channelEmotes || []).forEach(e => names.add(e.code));
        (d.sharedEmotes || []).forEach(e => names.add(e.code));
      }
    } catch {}
  }

  const emotes = [...names];
  emoteCache.set(key, { emotes, at: Date.now() });
  return { success: true, emotes };
}
