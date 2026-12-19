# SignShift — architecture

## In one picture

```
                     ┌──────────────────────────── browser (static page, no build) ───────────────────────────┐
                     │                                                                                           │
   technician  ───▶  │  app.js  ── board ── rankItems / firstTenMinutes / readiness / readbackMatch (parse.js)  │
   signs ASL         │    │                                                                                      │
                     │    ├─ realtime.js ── WebRTC (sign-speak-events data channel) ─┐                          │
                     │    │      ▲ client secret (one session)                      │                          │
                     │    └─ api.js ── /files · /sign/translations · /sign/generations · /audio/speech          │
                     │        │                                                                                  │
                     │  store.js ── localStorage: ledger, settings, avatar job ids                              │
                     └────────┼──────────────────────────────────────────────────────────────────────────────────┘
                              │  HTTPS, Bearer <publishable key s8k_pk_…>  (CORS: any origin)
                              ▼
                    api.sign-speak.com/v1  ── IRIS 5 (slr) · slg.3 (avatar) · asr.1 · TTS
```

## Why a static page

- The judges must be able to open a link, free, through Jan 5. A static page on GitHub Pages has
  no server to pay for or keep alive.
- Sign-Speak's API answers CORS from any origin and offers **publishable** keys for browser use
  ("the same endpoints as a secret key, except `/usage`; give it a per-key quota"). So the page
  can talk to the API directly with a capped key; the owner's secret key never leaves the server.
- The ledger, settings and avatar job ids live in `localStorage`. Nothing of the worker's data is
  sent anywhere except the clip or live signing that Sign-Speak needs for recognition.

## Modules

| File | Responsibility |
| --- | --- |
| `js/api.js` | `SignSpeakClient`: `uploadFile` (multipart, `purpose` **before** `file`), `createTranslation` (`Idempotency-Key`), `getTranslation`, `createGeneration`, `getGeneration`, `speech`, `mintClientSecret`, `listModels`, `getUsage`. Polling helpers with timeouts. `SignSpeakError` keeps `status`, `code`, `param`, `request_id`. |
| `js/realtime.js` | `RealtimeSession`: mint client secret → `getUserMedia` (640×480) → `RTCPeerConnection` with the returned ICE servers → data channel `sign-speak-events` → **audio m-line before video** (an `addTransceiver('audio')` when there is no microphone) → SDP offer to `POST /realtime/calls` → trickle ICE via `PATCH` → handle `session.*`, `slr.*`, `asr.*`, `usage.update`, `error` → `DELETE` on hang-up. |
| `js/parse.js` | Deterministic structurer: equipment, severity, status, action, keywords, title; risk score; First-10-minutes ranking; readiness; read-back match. No network, no model. |
| `js/store.js` | localStorage namespace `signshift.v1.*`, default sample ledger, avatar job cache keyed by `hash(text|avatar)`. |
| `js/fixtures.js` | Labelled SAMPLE shift (5 notes) and sample clips (the Sign-Speak explainer clip + a scripted sample that works without a key). |
| `js/app.js` | Views (board · sign · bridge · about), dialogs (item/read-back, settings), event delegation, live-session plumbing. |

## Data model (one ledger entry)

```json
{
  "id": "e-lx3k2-481",
  "text": "Press 4 light curtain fault. The guard is off and lockout is applied. …",
  "title": "Press 4 light curtain fault.",
  "equipment": "Press 4",
  "severity": "safety",            // safety | quality | info
  "status": "open",                // open | watching | fixed
  "author": "Dana R. · Night shift",
  "createdAt": "2026-12-19T00:58:00.000Z",
  "enteredShift": 4,
  "source": { "kind": "live", "model": "iris.5.glance-…", "confidence": 0.71, "seconds": 6.2 },
  "ack": { "by": "Sam T.", "at": "…", "transcript": "…", "matched": ["press","guard","lockout"], "ratio": 0.75 },
  "asl": { "jobId": "slggen_…", "text": "…" },
  "edited": { "title": "…" }        // optional overrides from the editor
}
```

`severity`, `status`, `title`, `equipment`, `keywords` are re-derived from `text` on load by
`structureNote()`, then `edited` overrides are applied — so an edit never fights the parser.

## Ranking and the brief

- `scoreItem = (severity weight + 15 × shifts carried over) × (0.6 if watching else 1)`
  — Safety 100, Quality 50, Info 20. Fixed items are filtered out before scoring.
- `firstTenMinutes` = top 4 by score. `briefText()` joins their titles into one paragraph for the
  avatar ("First: … Next: …").
- `readiness` starts at 100 and subtracts for each open item (open Safety −22, watching Safety
  −10, open Quality −8, watching Quality −4, Info −2/−1), clamped to 0–100.

## Read-back match

`readbackMatch(item, heardText)`: take up to 8 keywords of the item (stop-words removed), stem-compare
the first 6 characters against the read-back transcript. `ok` requires at least 2 key signs (or all
of them if fewer) and a 0.4 ratio. The UI shows exactly which key signs were heard (`✓ guard`) and
which were missing — the worker can sign again. The acknowledgement is stored only after the
worker presses **Confirm**; the transcript and matched signs are kept beside it.

## States, failures, and what the user sees

- No key → **Sample mode**: sample shift is editable, the scripted sample runs the whole flow with
  `scripted sample — no API call` printed under the transcript, ASL/live buttons explain that they
  need a key.
- `beta` fallback: a live session asking for the preview `slr-continuous` feature carries
  `Sign-Speak-Beta: slr-continuous`. If the account cannot use it (400/403), the session is minted
  once more without the preview fields and the user is told.
- Every API error is shown as `code · HTTP status — message (request id)` from the API's error
  body; nothing is silently swallowed.
- A live session hangs up when you leave the view, when the utterance is done, when the dialog
  closes, or on reload — no idle WebRTC connection stays open.
- Avatar output URLs are short-lived, so only the **job id** is cached and the generation is read
  again for a fresh URL; a 404 (job expired or created by another key) regenerates it.

## Tests

- `tests/parse.test.mjs` — 9 Node tests for equipment/severity/status extraction, structure,
  scoring, brief, readiness, read-back, keywords (`node --test tests/*.test.mjs`).
- The browser flows were driven with Playwright: a local smoke test (no key) and a mocked
  Sign-Speak API test that asserts the multipart field order, the `Idempotency-Key`, polling,
  the avatar output URL, `/models`, `/usage`, and the realtime client-secret request shape.
