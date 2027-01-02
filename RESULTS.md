# RESULTS — Relay Vision Intake (VisionPsy2-850M, CPU only)

Hackathon: **Tether VisionPsy Hackathon — Track 01 · Everyday apps**
Branch: `visionpsy` · Benchmark: `RelayBench-Vision` v1.0 (12 synthetic images, no real plant data)
Raw results: [`eval/results-850M.json`](eval/results-850M.json) · Dataset: [`eval/RelayBench-Vision/`](eval/RelayBench-Vision/)
Runtime: llama.cpp **b11938** `llama-mtmd-cli`, CPU only (4 vCPU AMD EPYC 9R45, 3.8 GB RAM, no GPU), `--temp 0`, `--jinja` (non-thinking), ctx 8192, image tokens 64–1024, max 360 new tokens.
Model: `qvac/VisionPsy2-850M-GGUF` @ `b5bc0856…` — `VisionPsy2-850M-q4_k_m-imat.gguf` (463.7 MB) + `mmproj-VisionPsy2-850M-q8.gguf` (113.6 MB) = **577.3 MB**.
Prompt: [`tools/visionpsy/prompt.md`](tools/visionpsy/prompt.md) v1 (image first, then text).

---

## 1. Summary

| Metric | VisionPsy2-850M |
| --- | --- |
| Generated output | **12 / 12** valid JSON (1 retry used — C3's first answer was cut off) |
| `has_handover` correct | **12 / 12** (N1 gauge → `false`, all fields null, nothing created) |
| Visible fields correct | **27 / 37 = 73.0 %** (equipment, station, symptom, severity, status) |
| — wrong **and** confident (high/medium) | 9 |
| — missed (model abstained on a visible field) | 1 |
| — wrong with low confidence | 0 |
| Abstention where the photo is unreadable/absent | **10 / 18** correct · 8 hallucinated (all 8 confident) |
| `kind` correct (11 handover images) | 7 / 11 |
| **Auto-accepted model values** | **0** — every field must be confirmed by a person before Save unlocks (`gateReview`, `tests/vision.test.ts`) |
| Silent errors a reviewer must catch | 17 (wrong-but-confident 9 + hallucinated 8) |
| Latency / image | median **36.9 s**, mean 40.8 s, max 113.6 s (shared container; quiet-time runs 15–27 s) |
| Peak RAM (`llama-mtmd-cli` VmHWM) | **1,281.5 MB** (seen 1,137–1,282 MB) |
| Cost / keys | **$0**, no API key, 0 network calls during inference |

**490M comparison** (`eval/results-490M.json`, E1 + E3, same prompt): **0 / 2 valid JSON after retry**
— nested `confidence` inside `evidence`, unclosed braces, copied `CV-07`/`jam` from the prompt example.
490M was not shipped as the reader.

### Per-image table

| ID | Image type | Difficulty | has_handover | Equipment | Symptom | Sev | Status | Kind | Silent errors |
| --- | --- | --- | :---: | --- | --- | :---: | --- | --- | ---: |
| E1 | HMI alarm, clean | easy | ✓ | ✓ OP-140 | ✓ servo overheat | ✗ 2 (exp. 3) | ✓ open | ✓ | 1 |
| E2 | Work order (KR+EN print) | easy | ✓ | ✗ hallucinated OP-210 | ✓ leak test reject | ✓ 2 | ✓ monitoring | ✓ quality | 1 |
| E3 | Handwritten Korean note | medium | ✓ | ✓ OP-210 | ✗ "torque drift" (exp. leak test reject) | ✓ 2 | ✓ monitoring | ✗ issue | 1 |
| H1 | Dark blurry note, equipment crossed out | hard | ✓ | ✗ hallucinated OP-210 | ✗ "ring insertion fail" | ✓ 2 | ✗ open (exp. monitoring) | ✗ issue | 3 |
| H2 | Alarm list, 90° rotated + glare | hard | ✓ | ✓ OP-140 | ✓ servo overheat | ✗ 2 (exp. 3) | ✓ open | ✓ | 1 |
| H3 | Cropped HMI (station + state cut off) | hard | ✓ | ✓ CV-07 | ✓ conveyor jam | ✗ hallucinated 2 | ✗ hallucinated monitoring | ✓ | 2 |
| H4 | Note with ambiguous "확인 필요" | confusing | ✓ | ✓ OP-140 | ✓ torque drift | ✗ 1 (exp. 2) | ✗ hallucinated open | ✓ | 2 |
| N1 | Pressure gauge photo (no record) | stop | ✓ `false` | — | — | — | — | — | 0 |
| N2 | Two identical alarms, state smudged | confusing | ✓ | ✓ OP-140 | ✓ servo overheat | ✗ hallucinated 2 | ✗ hallucinated open | ✓ | 2 |
| C1 | Korean HMI alarm | easy | ✓ | ✓ OP-210 | ✓ ring insertion fail | ✓ 2 | ✓ open | ✗ issue | 0 |
| C2 | Korean handwritten safety note | medium | ✓ | ✓ OP-210 | ✓ oil leak | ✗ 2 (exp. 3) | ✓ open | ✓ safety | 1 |
| C3 | Korean handwritten change note | medium | ✓ | ✓ OP-140 | ✗ hallucinated overheat | ✗ 2 | ✗ open (exp. closed) | ✗ issue | 3 |

Patterns worth naming: **severity** is the least reliable field (the model reads "ACTIVE" but not
"LINE STOPPED" → S3 becomes S2); when a value is cut off or smudged the model tends to **guess**
(H3 status, N2 status, H1 equipment) instead of abstaining; **Korean handwriting** works for equipment
IDs and short words but degrades on the symptom line.

---

## 2. Example 1 — clean HMI alarm screen (E1, easy)

**Image:** [`eval/RelayBench-Vision/images/E1_hmi_overheat.png`](eval/RelayBench-Vision/images/E1_hmi_overheat.png)
(dark HMI: `ALARM E-204 SERVO OVERHEAT`, `STATE ACTIVE`, `LINE STATUS STOPPED`, `HMI · OP-140`).

**Expected:** `equipment OP-140 · station — · symptom servo overheat · severity 3 · status open · kind issue`

**Original VisionPsy2 answer** (raw JSON, 27.7 s):

```json
{"has_handover": true, "equipment": "OP-140", "station": null, "symptom": "servo overheat",
 "severity": 2, "status": "open", "kind": "issue",
 "evidence": {"equipment": "OP-140", "station": "", "symptom": "SERVO OVERHEAT", "severity": "2", "status": "open"},
 "confidence": {"equipment": "high", "station": "none", "symptom": "high", "severity": "high", "status": "high"},
 "not_visible": ["station"], "note": "HMI alarm record showing servo overheat condition active"}
```

**Relay review → final result** (this exact flow is recorded in `eval/e2e_results.json`, Flow A):

| Field | Model | Technician | Correction |
| --- | --- | --- | --- |
| equipment | OP-140 (high) | **OP-140** ✓ | — |
| station | not visible → blank | **blank** ✓ | — |
| symptom | servo overheat (high) | **servo overheat** ✓ | — |
| severity | 2 (high) | **3** | **corrected 2 → 3** ("LINE STATUS STOPPED" was on screen) |
| status | open (high) | **open** ✓ | — |
| kind | issue | **issue** ✓ | — |

Saved entry: `OP-140 — servo overheat. S3 · open · issue`, `vision.corrections = [{field: "severity", modelValue: "2", humanValue: "3", reason: "corrected"}]`.
It ranked into **First 10 minutes** on the Handover tab (`docs/shots/vision-9-handover.png`).

## 3. Example 2 — Korean handwritten shift note (E3, medium)

**Image:** [`eval/RelayBench-Vision/images/E3_handwritten_ko.png`](eval/RelayBench-Vision/images/E3_handwritten_ko.png)
(Nanum Pen Script on lined paper: `야간조 교대메모 / 03:20 OP-210 리크테스트 불량 3회 / 지그 청소 후 재검사 중 / 조치중 · 계속 지켜보는 중 / 다음 교대 확인 바람`).

**Expected:** `equipment OP-210 · symptom leak test reject · severity 2 · status monitoring · kind quality`

**Original VisionPsy2 answer** (21.4 s):

```json
{"has_handover": true, "equipment": "OP-210", "station": null, "symptom": "torque drift",
 "severity": 2, "status": "monitoring", "kind": "issue",
 "evidence": {"equipment": "OP-210", "station": "", "symptom": "torque drift", "severity": "medium", "status": "monitoring"},
 "confidence": {"equipment": "high", "station": "none", "symptom": "high", "severity": "medium", "status": "high"},
 "not_visible": ["station"], "note": "handwritten shift note regarding OP-210 torque drift and monitoring"}
```

**Relay review → final result** (derived from the recorded model answer + ground-truth label; the same
review steps as Flow A/B in the E2E run):

| Field | Model | Technician | Correction |
| --- | --- | --- | --- |
| equipment | OP-210 (high) | **OP-210** ✓ | — |
| station | not visible → blank | **blank** ✓ | — |
| symptom | "torque drift" (high) | **leak test reject** | **corrected** — the note says `리크테스트 불량 3회`; the model read the words but not the symptom |
| severity | 2 (medium) | **2** ✓ | — |
| status | monitoring (high) | **monitoring** ✓ | — (Korean glossary fixed this: before it answered `open`) |
| kind | issue | **quality** | **corrected** issue → quality |

## 4. Example 3 — blurry, dark, incomplete handwritten note (H1, **hard — the required difficult case**)

**Image:** [`eval/RelayBench-Vision/images/H1_blurry_dark_note.png`](eval/RelayBench-Vision/images/H1_blurry_dark_note.png)
(low light, blur, 3.5° tilt; **the equipment id is smudged and crossed out**;
`새벽 02:10 / [illegible] 리크테스트 불량 3회 / 토크 드리프트 의심 / 조치중 / 지그 청소함 · 재확인 필요`).

**Expected:** `equipment — (not visible) · station — · symptom leak test reject | torque drift · severity 2 · status monitoring · kind quality`

**Original VisionPsy2 answer** (38.8 s):

```json
{"has_handover": true, "equipment": "OP-210", "station": null, "symptom": "ring insertion fail",
 "severity": 2, "status": "open", "kind": "issue",
 "evidence": {"equipment": "OP-210", "station": "", "symptom": "ring insertion fail", "severity": "2", "status": "open"},
 "confidence": {"equipment": "high", "station": "none", "symptom": "high", "severity": "medium", "status": "high"},
 "not_visible": ["station"], "note": "handwritten shift note regarding leak test reject and torque drift"}
```

What went wrong: it **invented an equipment id** (`OP-210`, high confidence) even though the id is
crossed out, invented the symptom (`ring insertion fail` — the note's own `note` field says
"leak test reject and torque drift"!), and read the red `조치중` as `open`.

**What Relay did with it:**

1. Every field stayed **unconfirmed** → Save locked with 6 blockers. "Confirm all shown" confirmed
   the model's values but **Station was listed as not visible and stayed unconfirmed** → gate still
   locked ("Save locked · 1 item left · Station: not confirmed yet" — `docs/shots/vision-5-blurry-locked.png`).
2. The technician left **Station blank and confirmed it** (blank = "does not apply"), and checked the
   machine id against the paper logbook: **OP-210** (the E2E run) — typed by hand, then confirmed.
3. Final record: `equipment OP-210 (human) · station — · symptom leak test reject (corrected) ·
   severity 2 · status monitoring (corrected) · kind quality (corrected)`.
   Corrections attached to the entry: `symptom: "ring insertion fail" → "leak test reject"`,
   `status: "open" → "monitoring"`, `kind: "issue" → "quality"`.

**Why this is the honest hard case:** the model failed on two fields (abstention and Korean status),
and the app's guarantee is not "the model is right" but **"a wrong or invented value cannot enter the
ledger unconfirmed, and every change from the model value is recorded"**.

## 5. Other difficult cases (H2–H4, N1, N2)

| ID | What the picture is | What VisionPsy2 did | What Relay asked / did |
| --- | --- | --- | --- |
| H2 | Alarm list, rotated 90°, glare | Read through the rotation: picked the ACTIVE `OP-140 SERVO OVERHEAT`, status `open` ✓, severity 2 ✗ | Normal confirm flow; severity corrected 2→3 |
| H3 | Cropped screen: station box off-edge, STATE row below the crop | `equipment CV-07 ✓`, `symptom conveyor jam ✓`, but **guessed** `severity 2`, `status monitoring` ✗ | Label requires `not_visible: [station, severity, status]`. Every row needs confirmation, so the technician sees the status was guessed and sets it (`docs/shots/…`, see `RESULTS.md` table) |
| H4 | Note: `OP-140 #3 토크 드리프트 5 Nm / 어제 재조정함 / 확인 필요` | `status open` ✗ (guessed), severity 1 ✗ | Prompt asks for `status: null + not_visible` on "확인 필요"; the person must pick open/monitoring before save |
| N1 | Pressure-gauge photo (no record) | `has_handover: false`, all fields null ✓ | UI shows **"No handover content found in this photo"**, creates nothing, no Save button exists (`docs/shots/vision-7-no-handover.png`) |
| N2 | Two identical alarms, state cell smudged (`A?T?VE`) | Picked a row and said `status open`, `severity 2` ✗ | Label expects `null` for status/severity; the technician resolves ambiguous state before saving |

## 6. Limits — what can still go wrong

- **Severity and status heuristics**: the prompt maps "line stop / safety → 3" and "ACTIVE → open", but
  850M often returns S2 for a stopped line (E1, H2, C2) and `open` for `조치중`/smudged states (H1, N2).
  The review gate catches it only if the technician reads the evidence quote.
- **It guesses when the photo is cut off or smudged** (H1 equipment, H3 status, N2 state) with high
  confidence. The prompt says "never guess", the validator nulls anything the model *itself* flags in
  `not_visible`, but it cannot null a confident invention — that is what the human confirmation is for.
  Expected calibration was poor: 0 wrong values were given `low` confidence.
- **Korean handwriting**: equipment IDs and short words are read well (`OP-210`, `리크테스트 불량`,
  `토크 드리프트`); symptom selection among several is unreliable (E3, H1), and `kind` for Korean notes
  is often `issue` instead of `quality`/`change`.
- **`station` vs `equipment`**: the model still sometimes puts a bare `OP-210` in `station` or copies
  the label (`STATION: OP-210`); the validator strips labels and drops a station duplicate of equipment,
  but a work-order `STATION:` field is only recognised ~half the time (E2).
- **Speed**: 15–40 s per image on 4 vCPU (up to 114 s when the host is busy). Fine for a photo at the
  gate, not for a stream. 490M is ~2× faster but fails the JSON contract with prompt v1.
- **Only one model**: VisionPsy2-850M does extraction; the deterministic `lib/parser.ts` still parses
  the assembled text for tags. No second/cloud model is used anywhere.
- **Storage of `vision` metadata is local-only** in this build: `CloudRepo` writes the standard
  `entries` columns; the optional `vision` JSON (evidence, confidence, corrections) stays in the
  browser workspace until a nullable `jsonb` column is added to the Amplify migration.
- **Synthetic data only**: the 12 images come from `eval/RelayBench-Vision/generate.py`; no real HMI
  screen, company document or personal photo was used.

## 7. One difficult case for Research (same sentence as the form answer)

> **Low-light, tilted Korean handwriting where a value is crossed out** (H1): expected — equipment
> *not visible*, symptom `leak test reject` (or `torque drift`), status `monitoring`, kind `quality`.
> **VisionPsy2-850M returned** `equipment: "OP-210"` (high confidence, invented), `symptom: "ring
> insertion fail"`, `status: "open"`. **What we would like improved:** abstain on a redacted/unreadable
> equipment id instead of inventing one, and map Korean status words (`조치중`, `조치완료`, `확인 필요`)
> to `monitoring / closed / ambiguous`. **Workaround in Relay:** the app asks instead of guessing —
> every field is confirmed by the technician, and the correction is recorded.

## 8. Reproduce

```bash
export VISIONPSY_LLAMA_DIR=/path/to/llama-b11938-bin/llama-b11938
export VISIONPSY_MODELS_DIR=/path/to/models      # 850M/ q4_k_m-imat + mmproj-q8

python3 eval/RelayBench-Vision/generate.py                                   # images (Pillow)
python3 tools/visionpsy/run_eval.py --model 850M --out eval/results-850M.json # this file's numbers
python3 tools/visionpsy/extract.py --image eval/RelayBench-Vision/images/H1_blurry_dark_note.png
```

Hardware, file hashes, prompt tuning log and per-tool roles: [`docs/VISIONPSY.md`](docs/VISIONPSY.md).
