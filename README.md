# TTV Chat Translator

Chrome extension that auto-translates Twitch chat messages to English while preserving Twitch, 7TV, and BTTV emotes.

## Features

- Auto-detects non-English messages and translates them inline
- Preserves Twitch native emotes (already rendered as images)
- Preserves 7TV and BTTV emotes — global emote lists fetched from their APIs
- 60ms render delay lets the 7TV/BTTV browser extension convert emote text to images before translation reads the DOM
- Translation cache (1000 entries) and 120ms request queue to avoid hammering the API
- Per-channel emote lists reloaded on SPA navigation
- On/Off toggle in the extension popup
- No API key required (uses Google Translate's free endpoint)

## Install

1. Clone or download this repo
2. Open `chrome://extensions/`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** → select this folder
5. Open Twitch — non-English chat messages will show a translated line below them

## How translations appear

```
Hola como estas Kappa
[ES] Hello how are you Kappa
```

The language badge uses Twitch purple. English messages are not annotated.

## Emote support

| Source | Coverage |
|--------|----------|
| Twitch native | Full — rendered as `<img>` by Twitch before content script reads the DOM |
| 7TV (with 7TV extension) | Full — rendered as `<img>` before content script reads the DOM |
| 7TV (without 7TV extension) | Global emotes — fetched from `7tv.io/v3/emote-sets/global` |
| BTTV | Global emotes — fetched from `api.betterttv.net` |
| Channel-specific emotes | Fetched if Twitch numeric user ID is found in page DOM |

## Files

| File | Purpose |
|------|---------|
| `manifest.json` | Extension manifest (MV3) |
| `background.js` | Service worker: translation API calls, emote list fetching |
| `content.js` | Chat observer, text extraction, translation display |
| `styles.css` | Styles for translation badge and text |
| `popup.html` / `popup.js` | Extension popup toggle UI |

## Privacy

No data is stored or sent to any server other than Google Translate's public endpoint with the chat text you choose to translate. No account or API key required.

## License

MIT
