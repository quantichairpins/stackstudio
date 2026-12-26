# Stack Studio

Mobile-first, buildless memorized-deck practice. Serve `docs/` over HTTP(S) (the application loads its bundled voice bank via fetch).

Mnemonica stack data is held in the STACKS object in `docs/app.js`. The engine uses card codes and 1-indexed positions. To support additional stacks, add validated stack entries and a selector that rebuilds the deck and namespaces local storage.

- **# → Card** and **Card → #** flashcard practice; tap to flip, swipe horizontally to navigate, or use Previous / Next.
- Recite from the current spot in either mode, respecting the chosen sequence, deck range and shuffle. The audio plays the prompt, leaves an adjustable recall pause, reveals the answer and moves onward.
- The top-right settings dialog contains the stack (currently Mnemonica by Juan Tamariz), recitation language (English or Français (Canada); French is the initial default), recall pause, and voice speed. Preferences are stored locally. The interface remains in English. Audio is a single standard media track built in the browser from the 104 bundled, deterministic spoken clips for the selected language. It does not depend on timers or speech-synthesis callbacks while the phone is locked. The display follows the media clock on return to the app. Media Session controls are used where supported; actual iOS lock-screen behavior still requires device testing.
- Full stack, quarter-deck range, missed-card practice, ordered or shuffled sessions.
- Compact four-column reference with 13 entries per column, with the same direction toggle as practice, sortable by stack number or by suit (one Ace-to-King column each for spades, hearts, clubs, and diamonds).

Missed cards are stored locally in the browser. No server API or runtime external dependency is required. The twelve court faces are original, locally bundled illustrations inspired by traditional English-pattern cards; they are not brand replicas. The French and English practice voices use region-specific neural speech (fr-CA-SylvieNeural and en-US-JennyNeural). Both banks were rendered in connected batches and separated with verified sentence-boundary metadata, with consistent gain and preserved speech endings. The 208 short clips are bundled as 16 kHz PCM, with no speech service or browser TTS needed at runtime. For optional build-time regeneration, see `scripts/build-natural-voice-banks.py` (edge-tts 7.4.2, NumPy, FFmpeg). French aces use a phonetic synthesis override ("asse") to preserve the final /s/ in "as"; the phrase metadata retains standard French spelling. Run `scripts/patch-french-aces.py` with the same build-time dependencies to regenerate just those four clips. Prior local synthetic voice builders remain available. The voice track for each session is assembled locally; no text-to-speech requests are made at runtime.

Stack sequence corroborated with https://ulearnmagic.com/mnemonica-stack-order-juan-tamariz/ and https://mem-deck.com/stacks/tamariz/.

Run `node tests/smoke.cjs` for the automated checks.

## Hosting on GitHub Pages

This is a static, self-contained app. No build step, server, API keys, or runtime dependencies are needed.

1. Push these files to the `main` branch of a repository.
2. In repository Settings → Pages, select **Deploy from a branch**.
3. Choose **main** and **/docs**, then Save.

For local testing, run `python3 -m http.server 8000 --directory docs` and open http://localhost:8000.

Practice preferences and missed cards are stored in local storage on the current website origin; they do not carry over automatically from the ChatGPT-hosted Site.
