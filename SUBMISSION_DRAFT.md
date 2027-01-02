# SUBMISSION DRAFT — Relay Vision Intake · Tether VisionPsy Hackathon (Track 01 · Everyday apps)

Status: draft prepared 2027-01-02 (before the submission window). **Not submitted** — DoraHacks sign-in /
Register / Submit Build are human steps after 2027-01-11 21:00 KST.
Repo: https://github.com/absz991013-blip/relay-handover — branch **`visionpsy`** (the AWS submission branch
`amplify-your-ideas` and its live app stay frozen).
Video: _TBD — 2-minute public video, to record 11–17 Jan on the `visionpsy` build._

---

## 1. Project description (paste into DoraHacks "Project")

**Relay Vision Intake — one photo becomes a handover card, read on the plant floor's own CPU.**

**Who it helps.** Technicians on three-shift vehicle engine assembly lines (the author is one, at a
Korean automaker). The most important ten minutes of the day are the handover at the gate, and the
information is scattered across HMI alarm screens, work orders and handwritten night-shift notes.
At 03:00, with gloves on, nobody types that into a form. Today Relay v1 could only accept typed notes.

**What Relay v1 already had (reused, 13–31 Dec 2026).** A deterministic English/Korean shorthand parser,
a carry-over ledger, a recurrence radar that counts temporary closes, a First-10-minutes brief with a
readiness score, a 12-shift fictional engine-line seed, and a Next.js UI with local (browser) and
Amplify Gen 3 cloud storage. No model at all.

**What this hackathon adds (branch `visionpsy`).** **Relay Vision Intake**:

1. Attach a photo (file, drag-drop, clipboard or one of the bundled synthetic samples).
2. **QVAC VisionPsy2-850M** — GGUF `q4_k_m-imat` 464 MB + `mmproj-q8` 114 MB, run by upstream
   **llama.cpp b11938** on CPU, greedy, non-thinking, 0 network calls, $0, no key — returns one JSON
   record: `has_handover`, `equipment`, `station`, `symptom`, `severity`, `status`, `kind`, plus the
   exact **evidence quote** read from the image, a **confidence** per field, and `not_visible[]`.
3. Relay shows the photo next to a six-field review with the quote and confidence. **The model
   proposes, the technician disposes:** Save stays locked until every field is confirmed (a blank
   field the photo does not show must be confirmed blank), and any value the technician changes is
   recorded as a **correction** (`model value → human value`, reason, time).
4. Saved entries carry `vision: {model, promptVersion, confidence, evidence, notVisible, corrections[]}`
   and flow into the unchanged brief, ledger and recurrence radar — a photo entry can be ranked in
   the First 10 minutes and survive shift changes like any typed note.
5. If the photo has no handover content (e.g. a pressure gauge), VisionPsy2 answers
   `has_handover=false` and Relay **creates nothing**.

**How VisionPsy2 contributes (it is not decoration).** The photo layer *is* VisionPsy2: without it
there is no field extraction, no evidence quote, no "what is not visible", and the feature does not
exist. No other model is used; the deterministic parser only keeps tagging the assembled text.

**How it was built.** AI coding assistants (Claude Code / OpenAI Codex-style agents) were used during
development; per the organizer's Q&A the submitted code remains the author's work. All 12 benchmark
images are synthetic (`eval/RelayBench-Vision/generate.py`, fictional data); no company screen,
document or personal photo is used.

**Links.**
- Code: `https://github.com/absz991013-blip/relay-handover/tree/visionpsy` (MIT)
- Results: `RESULTS.md` at repo root · raw `eval/results-850M.json` · dataset `eval/RelayBench-Vision/`
- Setup/device/hashes: `docs/VISIONPSY.md` · reused vs new: `REUSED.md`
- Video: _TBD (public link, ≤2:00, one tricky case)_
- Screenshots: `docs/shots/vision-1-review-locked.png` … `vision-9-handover.png`

---

## 2. DoraHacks form — three questions

**① Model setup**

> QVAC VisionPsy2-850M (Hugging Face `qvac/VisionPsy2-850M-GGUF`, Apache-2.0, Qwen3.5-0.8B backbone),
> revision `b5bc085688ccfa7000829ebfdc23dee970940b05`. Files: `VisionPsy2-850M-q4_k_m-imat.gguf`
> (463,741,120 B, sha256 `099b4eb3…b4c46`) + `mmproj-VisionPsy2-850M-q8.gguf` (113,564,288 B, sha256
> `fb80f1cd…bc5d8`) = 577.3 MB. Runtime: upstream llama.cpp release **b11938** (`llama-mtmd-cli`, the
> release pinned by tether-ai-research/qvac-visionpsy2), **CPU only** (`-ngl 0`, `-t 4`), `--temp 0`
> greedy, `--jinja` → non-thinking (`enable_thinking=false`), ctx 8192, image tokens 64–1024, max 360
> new tokens, image sent before text. Prompt: `tools/visionpsy/prompt.md` v1 (system + user text in
> the repo; output schema `tools/visionpsy/schema.json`). Device: 4 vCPU AMD EPYC 9R45, 3.8 GB RAM,
> **no GPU**, Linux x86_64 (measured in the build container). Median **36.9 s/image** (quiet runs
> 15–27 s), peak RSS **1,281.5 MB**. No other model is used (490M was tested and rejected: 0/2 valid
> JSON). Cost $0, no API key, no outbound request.

**② Where the results are**

> `RESULTS.md` at the repo root (branch `visionpsy`): summary table over the 12-image synthetic
> benchmark `RelayBench-Vision` (3 representative examples — E1 clean HMI alarm, E3 Korean handwritten
> note, H1 blurry dark note with the equipment id crossed out — each with the expected record, the
> original VisionPsy2 JSON answer, the final confirmed record and the corrections marked), plus
> H2–H4, N1 (stop) and N2. Headline: 12/12 valid JSON, 12/12 `has_handover`, visible fields 27/37
> (73.0 %), abstention 10/18, kind 7/11, **0 auto-accepted model values** (save is locked behind
> per-field human confirmation), 17 silent errors all forced through review.
> Raw numbers: `eval/results-850M.json` (and `results-490M.json`). Dataset + generator + labels:
> `eval/RelayBench-Vision/`. One-command rerun: `python3 tools/visionpsy/run_eval.py --model 850M`.
> E2E with the real runner and UI: `eval/e2e_results.json` (23/23), screenshots `docs/shots/vision-*.png`.

**③ One difficult case for Research**

> **Low-light, tilted Korean handwriting where a value is crossed out** (`H1_blurry_dark_note.png`).
> Expected: equipment *not visible*, symptom `leak test reject` (or `torque drift`), status
> `monitoring`, kind `quality`. VisionPsy2-850M returned `equipment: "OP-210"` (high confidence —
> invented, the id is smudged and crossed out), `symptom: "ring insertion fail"`, `status: "open"`.
> What we would like improved: abstain on a redacted/unreadable equipment id instead of inventing
> one, and map Korean status words (`조치중`, `조치완료`, `확인 필요`) to `monitoring / closed /
> ambiguous`. Workaround in Relay: the app asks instead of guessing — every field is confirmed by the
> technician and the correction is recorded.

---

## 3. Checklist for the submission window (11–17 Jan 2027, KST)

| When | Step | Who |
| --- | --- | --- |
| now → 1/10 | DoraHacks account + Register for the hackathon (free? confirm on the Register screen) | **user (account creation)** |
| 1/11 21:00+ | Hackathon-week commits on `visionpsy` (final prompt pass, fresh eval, README/RESULTS final), append them to `REUSED.md` | agent |
| 1/11–15 | Record 2-minute demo video (E1 flow → H1 locked gate + correction → N1 no-handover → result card) | agent prepares, user approves upload |
| 1/15–16 | YouTube **public** upload (user's `gongmo` channel) · check link plays without login | **user approval** |
| 1/16 | `Submit Build` on DoraHacks: paste §1, +Video, +GitHub repo (branch `visionpsy`), form ①–③, verify links without login | **user clicks Submit** (+ agent verifies) |
| 1/17 18:00 | Target submission (deadline 1/18 01:00) | — |
| after results | USDT payout: wallet / KYC — **user's decision** (organizer still had not confirmed network/KYC as of 2026-12-31) | user |

Open items to re-check in the organizer Q&A before submitting: USDT network/KYC, entry fee, whether
AI-assisted disclosure needs a particular format (assistant use is allowed; this draft states it in §1).
