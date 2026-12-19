# SignShift — the handover that works in sign

**The IRIS 5 Hackathon entry (Sign-Speak API) · 2026-12-31**

On a factory line that runs three shifts a day, the most important ten minutes of the day are a
spoken conversation at the gate. If you are Deaf, that conversation never reaches you. SignShift
turns a Deaf technician's **signed** handover into a structured shift brief with Sign-Speak
**IRIS 5** — and hands the brief back **in ASL**.

- **Live app:** `https://absz991013-blip.github.io/relay-handover/signshift/` (static site, no login, free to use through Jan 5, 2027)
- **Code:** this folder (`signshift/` in `absz991013-blip/relay-handover`)
- **Demo video (≤3 min):** see the hackathon submission (`SIGNSHIFT_DEMO.md` has the script)
- **Docs:** [ARCHITECTURE.md](ARCHITECTURE.md) · [API_INTEGRATION.md](API_INTEGRATION.md)

## The problem

- About **12% of all US manufacturing workers** have hearing difficulty, and about **20%** of
  noise-exposed tested manufacturing workers have a material hearing impairment that makes
  following speech hard (CDC/NIOSH, *Manufacturing Statistics — Noise and Hearing Loss*, 2024).
- NIOSH calls hearing loss a safety hazard: workers who cannot hear or follow spoken directions
  struggle to do the job safely, and "in manufacturing an audible alert is often a sign of danger"
  (NIOSH Science Bulletin, 2021).
- ASL is a language of its own. A written English handover sheet is a second-language,
  time-pressured read — on a safety item.
- Video remote interpreting is the gold standard for meetings, but it is booked, minute-priced,
  and not standing at the gate at 05:50 for a ten-minute handover.

## What SignShift does

| Screen | What it does | Sign-Speak API |
| --- | --- | --- |
| **Handover board** | Ranks every open handover item by risk (Safety 100 · Quality 50 · Info 20, +15 per shift carried over). Top four become **First 10 minutes**. "Shift readiness" 0–100 shows how dirty the handover is. | — (deterministic, in the browser) |
| **Sign a note** | Live: the technician signs to the camera in a real IRIS 5 WebRTC session with live interim captions. Or batch: translate a recorded clip (URL or upload) with `/files` → `/sign/translations`. Then **Structure** pulls out Equipment · Type (Safety/Quality/Info) · Status (Open/Watching/Fixed) · Title, editable before it joins the board. | `/realtime/client_secrets`, `/realtime/calls` (`slr.start` / `slr.stop` / `slr.transcript.delta` / `slr.transcript.done`), `/files`, `/sign/translations` |
| **Read it in ASL** | One tap turns any item — or the whole brief — into a signing-avatar video with the English text underneath. | `/sign/generations` (`slg.3.md`, `v2-subject-1`), polled via `/sign/generations/{id}` |
| **Read-back** | For a Safety item the incoming worker **signs the item back**. IRIS 5 transcribes the read-back; SignShift matches the key signs (equipment, hazard, action) and records the acknowledgement only when enough of them come back. A real "did you understand?", not a tick-box. | realtime `slr` session |
| **Live bridge** | One shared WebRTC session between a Deaf worker and a hearing supervisor: ASL → English captions (`slr`), speech → captions (`asr`), **Speak it** (`/audio/speech`, TTS) and **Show it in ASL** (`/sign/generations`). | `slr` + `asr` modalities, `/audio/speech` |

## Honest scope: what is new, what is reused

- **New (written during the submission period, Dec 19–31, 2026):** everything SignShift-specific —
  live ASL capture, the batch clip path, the structurer (`js/parse.js`), risk ranking, the ASL
  brief, the read-back check, the live bridge, the whole UI, this README.
- **Reused:** the handover-ledger *idea* and the general shape of a plain-language handover parser
  from our earlier prototype **Relay** (an AWS hackathon entry, not part of this submission).
  `js/parse.js` was rewritten for SignShift; no Relay code is shipped here.

## Try it in 60 seconds (judges)

1. Open the app — the **Handover board** is preloaded with a labelled `SAMPLE` shift.
2. **Sign a note** → choose *"Sign-Speak hackathon explainer — first 30 s"* → **Run sample clip**.
   That runs a real ASL clip through IRIS 5 (batch) and gives you live text you can structure and
   add to the board.
3. Press **▶ Play this item in ASL** on any card → an avatar signs it.
4. On the **Press 4** safety item press **✓ Read-back** (live with a camera, or the scripted sample
   without signing).
5. **Live bridge** opens a real `slr` + `asr` WebRTC session if you allow camera and microphone.

No camera or ASL skills are needed for steps 1–4; the scripted sample is labelled
`scripted sample — no API call`.

## Run it locally

It is plain static files — no build step.

```bash
cd signshift
python3 -m http.server 8080     # then open http://localhost:8080
node --test tests/*.test.mjs    # parser / ranking / read-back unit tests (Node 18+)
```

## Configuration (`js/config.js`)

```js
window.SIGNSHIFT_CONFIG = {
  apiKey: '',                 // publishable key (s8k_pk_...) for the public demo; empty = sample mode
  assetBase: 'https://raw.githubusercontent.com/absz991013-blip/relay-handover/main/signshift/',
  apiBase: 'https://api.sign-speak.com/v1',
  slgModel: 'slg.3.md',
  batchModel: 'iris.5.glance',
};
```

- **Never** put a secret key (`s8k_sk_...`) in this file: it is served to every visitor. The
  Sign-Speak docs say a browser page uses a **publishable** key (`s8k_pk_...`) capped with a
  per-key quota and credit limit. The deployed demo does exactly that.
- Visitors can also paste their own key in **Settings** (kept only in their browser's
  `localStorage`).
- No server of our own: the ledger is in `localStorage`; only media sent for recognition goes to
  `api.sign-speak.com`.

## Repository map

```
signshift/
  index.html          single page (board · sign · bridge · how it works · settings dialog)
  css/styles.css      dark, high-contrast, keyboard-first
  js/config.js        deploy-time settings (publishable key, asset base)
  js/api.js           Sign-Speak REST client (files, translations, generations, speech, models)
  js/realtime.js      WebRTC realtime session (client secret, SDP offer, trickle ICE, events)
  js/parse.js         deterministic handover structurer + ranking + read-back match
  js/store.js         localStorage ledger + ASL job cache
  js/fixtures.js      labelled SAMPLE shift and sample clips
  js/app.js           views and event wiring (no framework)
  samples/            explainer-30s.mp4 — Sign-Speak's own hackathon explainer (first 30 s), used as the sample ASL clip
  tests/              node:test unit tests for js/parse.js
```

## Credits and limits

- The sample clip `samples/explainer-30s.mp4` is the first 30 seconds of Sign-Speak's own
  hackathon explainer from `sign-speak.com/hackathon` (a video captioned with IRIS 5). Used here,
  with attribution, only as a ready-made ASL clip for the demo.
- IRIS 5 is an ASL recognition model, not a certified interpreter. SignShift never presents it as
  one; for meetings, disciplinary or legal conversations, book a qualified interpreter.
- Recognition is not perfect — that is why safety items need a read-back and every note can be
  edited or deleted.
- The demo key is quota-capped. If its quota is spent the page says so and the sample data still
  works; connect your own key to keep going.

MIT © 2026 Jeonghyeon Park.
