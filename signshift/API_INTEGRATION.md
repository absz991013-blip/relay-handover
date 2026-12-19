# Sign-Speak API integration

Base: `https://api.sign-speak.com/v1` · Auth: `Authorization: Bearer <publishable key s8k_pk_…>` ·
Docs: https://docs.sign-speak.com

## Endpoints SignShift calls

| Endpoint | Where in SignShift | Notes |
| --- | --- | --- |
| `POST /realtime/client_secrets` | **Sign a note** (live), **Read-back**, **Live bridge** | Body is a `RealtimeSessionConfig`: `{modalities:["slr"], slr:{model:"iris.5.glance", fps:30, interim:{model:"iris.5.glimpse", rate_hz:3}, continuous:true}}`. Preview `continuous` needs `Sign-Speak-Beta: slr-continuous`. The returned one-session client secret (`s8k_cs_…`) and `ice_servers` go to the browser; the key never leaves the request header. |
| `POST /realtime/calls` | same | SDP offer (`application/sdp`) with the client secret → 201 → answer SDP. Then trickle ICE with `PATCH` (`application/trickle-ice-sdpfrag`). |
| data channel `sign-speak-events` | same | `slr.start` / `slr.stop`; receive `session.waiting` → `session.admitted` → `slr.transcript.delta` (interim, or continuous segments with `tentative/finalizing/final`) → `slr.transcript.done` (`text`, `confidence`, `model`, `segments`, `item_id`). Live bridge also receives `asr.transcript.delta` / `asr.transcript.done`. `usage.update` carries billed input seconds. Hang-up = `DELETE` on the call URL. |
| `POST /files` | **Sign a note** (uploaded clip) | `multipart/form-data`, `purpose=input` appended **before** `file`. Poll `GET /files/{id}` until `ready`. |
| `POST /sign/translations` | **Sign a note** (sample clip by URL, or uploaded clip) | `{model:"iris.5.glance", input:{url}|{file_id}, response_format:"json", hint}` + `Idempotency-Key: <uuid>`. Returns 202 `queued`; poll `GET /sign/translations/{id}` every 1.5 s until `completed` (`text`, `confidence`, `segments`, `usage.input_seconds`, dated `model`). |
| `POST /sign/generations` | **Read it in ASL** (item + brief), **Live bridge → Show it in ASL** | `{model:"slg.3.md", input:{text}, avatar:"v2-subject-1", background:"solid", background_color:"#0B1220"}` + `Idempotency-Key`. Poll `GET /sign/generations/{id}` until `completed`; play `output.url` (presigned, short-lived — re-read the job for a fresh URL). |
| `POST /audio/speech` | **Live bridge → Speak it** | `{input, voice:"default-male", language:"en"}` → MP3 body played by an `<audio>` element. |
| `GET /models` | Settings → **Test key** | Shows the account's models. |
| `GET /usage` | Settings → **Show usage** | Only for secret keys; a publishable key gets 403 and the UI says so. |

## Where IRIS 5 sits in the product

1. **Live ASL → English** (`slr` over WebRTC, `iris.5.glance` final, `iris.5.glimpse` interim at
   3 Hz, 30 fps, continuous preview): the technician signs a handover note; the final text of
   each utterance is the note text.
2. **Batch ASL → English** (`/sign/translations`, `iris.5.glance`): recorded clips (sample clip,
   or a phone recording uploaded by the worker) go through the same structurer.
3. **English → ASL** (`/sign/generations`, `slg.3.md`, avatar `v2-subject-1`): the incoming
   worker receives any item — or the whole "First 10 minutes" brief — as a signing avatar video,
   with the exact English text and an aria-live transcript underneath.
4. **Read-back**: the same `slr` session transcribes the worker signing a safety item back;
   `parse.js` compares key signs with the item and records the acknowledgement.
5. **Speech → text** (`asr` modality in the same bridge session) and **text → speech**
   (`/audio/speech`) complete the two-way bridge with a hearing supervisor.

## Rules the code respects (from the Sign-Speak docs)

- **`purpose` before `file`** in the multipart upload (`api.js: uploadFile`).
- **`Idempotency-Key`** on every create request (`POST /sign/translations`, `/sign/generations`).
  `SignSpeakError` keeps `request_id`; messages show `code · HTTP status — message`.
- **Audio m-line before video**; a microphone-less `slr` session still adds
  `pc.addTransceiver("audio")` before the video track (`realtime.js`).
- **One utterance per live session** in *Sign a note*: hang up right after `slr.transcript.done`
  so nothing stays connected (the bridge stays up because it is a conversation).
- **Secret key never in the page.** The demo config carries a quota-capped `s8k_pk_…`
  publishable key; everything else (user-supplied key) lives only in that visitor's `localStorage`.
- Small video for speed: camera requested at 640×480, 24 fps ideal (docs' FAQ recommendation).
- Preview features are requested with `Sign-Speak-Beta: slr-continuous` and fall back cleanly if
  the account cannot use them.

## What it costs (list rates, 1 credit = $0.25)

| Call | Rate | A 10-minute session |
| --- | --- | --- |
| IRIS 5 Glance batch (`/sign/translations`) | $0.125 / min | $1.25 |
| IRIS 5 Glance realtime | $0.25 / min | $2.50 |
| Avatar (slg.3) batch | $0.40 / signing min | $4.00 |
| TTS | $0.03 / min | negligible |
| ASR | $0.01 / min | negligible |

The $100 hackathon credit is roughly 400 minutes of live Glance, 800 minutes of batch Glance,
or 250 minutes of avatar — plenty for a full demo shift and the judging week. The live bridge
session bills realtime SLR only for recognized utterances; the session is closed as soon as the
tab leaves the view.
