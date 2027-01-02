# VisionPsy2 — how Relay Vision Intake runs on a CPU, and what was measured

Branch: `visionpsy` (Tether VisionPsy Hackathon, Track 01 — Everyday apps).
Everything here was measured on the same container that runs the app; nothing is estimated.

---

## 1. Device (what "your device" means in the submission)

| | |
| --- | --- |
| CPU | AMD EPYC 9R45, **4 vCPU** (x86_64) |
| RAM | **3.8 GB** (4,023,792 kB) — no swap assumption |
| GPU | **none** — `-ngl 0`, CPU only |
| OS | Linux 6.12 (container, glibc 2.41) |
| Python | 3.12.16 |
| Node.js | 24.24.0 |

The container is shared with other jobs, so wall-clock latency moves with background CPU load.
Numbers below are from the recorded evaluation (`eval/results-850M.json`) plus the quiet-time runs
noted in §6.

## 2. Model files (pinned revision + SHA-256)

Hugging Face repo: `qvac/VisionPsy2-850M-GGUF` @ **`b5bc085688ccfa7000829ebfdc23dee970940b05`**
(license Apache-2.0; backbone Qwen3.5-0.8B + Qwen3.5 ViT; 850M params).

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `VisionPsy2-850M-q4_k_m-imat.gguf` | 463,741,120 | `099b4eb34a15721bcc30f0213b8e46de86b2a7a4408b9d3c27cb1770233b4c46` |
| `mmproj-VisionPsy2-850M-q8.gguf` | 113,564,288 | `fb80f1cd24bc14b359cc19e5507bcd27b002b52bf82efe9e2810fed435cbc5d8` |
| **Total** | **577,305,408 (577.3 MB)** | |

490M comparison (not shipped as the reader — see §7): `qvac/VisionPsy2-490M-GGUF` @ `6cf5815fe06c87445e4870523d0d27b4225416c9`

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `VisionPsy2-490M-q4_k_m-imat.gguf` | 244,321,248 | `4a4e4740e1867d54acaa0d1a2eb189c08e30e1a63a29ee93cd4e0da9116595be` |
| `mmproj-VisionPsy2-490M-q8.gguf` | 113,564,288 | `fc5ef34ef2f6d5f87aa6876f678db20d1c49c2eaa3cd59a9e860309a4870a622` |

Download (no token needed):

```bash
hf download qvac/VisionPsy2-850M-GGUF \
  VisionPsy2-850M-q4_k_m-imat.gguf mmproj-VisionPsy2-850M-q8.gguf \
  --revision b5bc085688ccfa7000829ebfdc23dee970940b05 \
  --local-dir models/850M
```

## 3. Runtime — upstream llama.cpp, the release qvac pins (`b11938`)

The model runs on **stock upstream llama.cpp** (`qwen35` LM + `qwen3vl_merger` mmproj through
`libmtmd`), exactly the tag pinned in `tether-ai-research/qvac-visionpsy2/llama-cpp-inference/scripts/config.sh`
(`LLAMA_CPP_TAG=b11938`). The qvac repo documents `BACKEND=cpu ./scripts/build.sh` (clone + cmake build).

Two ways to get the binaries; the second is what this container used:

```bash
# (a) build from source, as qvac documents — needs cmake + g++ (not present in this container)
BACKEND=cpu ./scripts/build.sh
# -> llama.cpp/build_cpu/bin/llama-mtmd-cli, llama-server

# (b) official prebuilt release archive of the same tag (used here; 22.5 MB)
curl -L -o llama-b11938-bin-ubuntu-x64.tar.gz \
  https://github.com/ggml-org/llama.cpp/releases/download/b11938/llama-b11938-bin-ubuntu-x64.tar.gz
tar -xzf llama-b11938-bin-ubuntu-x64.tar.gz -C bin/llama-b11938
```

`llama-mtmd-cli` in that archive is build 11938, commit `19cce6919` (sha256
`441031f0e6409b80405000c5809a30083d51e6492869f19cbc262eeaa11f985e`).
It dynamically links `libgomp.so.1`; if the host lacks it, point `LD_LIBRARY_PATH` at a copy of
`libgomp.so.1` (both `tools/visionpsy/extract.py` and `serve.py` prepend `/workspace/.local/lib`
to `LD_LIBRARY_PATH`, which is where this container keeps it; on a normal Debian/Ubuntu host
`apt-get install libgomp1` is enough).

The raw command (same flags as qvac's `infer.sh` / `serve.sh`, with the context reduced to fit 4 GB):

```bash
llama-mtmd-cli \
  -m models/850M/VisionPsy2-850M-q4_k_m-imat.gguf \
  --mmproj models/850M/mmproj-VisionPsy2-850M-q8.gguf \
  --image eval/RelayBench-Vision/images/E1_hmi_overheat.png \
  -p "$(cat tools/visionpsy/prompt.md | ... SYSTEM + USER ...)" \
  -n 360 -c 8192 --temp 0 -t 4 \
  --image-min-tokens 64 --image-max-tokens 1024 \
  --jinja -ngl 0
```

| Setting | Value | Why |
| --- | --- | --- |
| `--temp 0` | greedy | repeatable, no sampling luck |
| `--jinja` | on | uses the GGUF chat template → **non-thinking** (`enable_thinking=false`) |
| `-c 8192` | ctx 8192 | qvac's eval uses 131,072, which does not fit 4 GB RAM; 8192 holds image tokens (≤1024) + prompt + 360-token answer |
| `--image-min-tokens 64 --image-max-tokens 1024` | qvac eval defaults (min 64) | 1024 keeps a 1024×768 screenshot at ~1k visual tokens; raising to 2048 changed E3's answer not at all (+5 s) |
| `-t 4` | 4 threads | 4 vCPU |
| `-ngl 0` | no GPU layers | CPU only |
| `-n 360` | max new tokens | the JSON record is ~150–230 tokens; 360 leaves room for `note` |

## 4. Flow, tool by tool

```
 photo (file / drag-drop / paste / sample)
        │  lib/vision-runner.ts  POST http://127.0.0.1:8765/extract  {imageBase64, mimeType}
        ▼
 tools/visionpsy/serve.py        loopback-only HTTP runner; one inference at a time
        │  tools/visionpsy/extract.py
        ▼
 llama-mtmd-cli (llama.cpp b11938, CPU)  +  VisionPsy2-850M q4_k_m-imat + mmproj q8
        │  prompt.md (v1, image first, then text), greedy, non-thinking
        ▼
 tools/visionpsy/validate.py     parse JSON (retry once on failure) → normalise → enforce
        │                         "not_visible ⇒ null", "value with confidence none ⇒ drop",
        │                         enum checks, code normalisation
        ▼
 lib/vision.ts (app)             createReview → per-field evidence + confidence →
        │                         human Confirm/Edit → gateReview (save locked) →
        │                         buildVisionEntry (+ corrections[])
        ▼
 lib/store.ts (LocalRepo)        Entry.vision = {model, promptVersion, confidence, evidence,
                                 notVisible, corrections[], latencyS, hasImage, imageRef, note}
        ▼
 lib/brief.ts / lib/recurrence.ts   first-10-minutes, recurrence radar, readiness — unchanged
```

| Tool | What it actually did |
| --- | --- |
| **VisionPsy2-850M** (q4_k_m-imat + q8 mmproj) | Read one image and produced the JSON record: `has_handover`, `equipment`, `station`, `symptom`, `severity`, `status`, `kind`, `evidence{}` (quotes), `confidence{}`, `not_visible[]`, `note`. Nothing else in Relay is a model. |
| **llama.cpp `llama-mtmd-cli` b11938** | Loaded the GGUF + mmproj, encoded the image (~1–2 s, ≤1024 tokens), ran greedy decoding on CPU. No patch, no plugin. |
| **`tools/visionpsy/extract.py`** | Built the command, ran the CLI, measured wall time and the child's peak RSS (polling `/proc/<pid>/VmHWM`), parsed and validated the answer, retried once when it was not JSON. |
| **`tools/visionpsy/serve.py`** | Exposed `GET /health` and `POST /extract` on `127.0.0.1:8765` with CORS for `localhost:*`; serialises requests (one 0.6 GB model, 4 GB RAM). |
| **`tools/visionpsy/validate.py`** | Normalised codes (`op 140 → OP-140`), enum aliases (`조치중 → monitoring`), enforced abstention rules so a guessed value can never be treated as confirmed. |
| **Relay `lib/vision.ts` + `components/vision-intake.tsx`** | Built the 6-field review with evidence and confidence, locked the Save button until every field is confirmed by the person (see `gateReview`), and wrote a correction record per changed field. |
| **Relay `lib/brief.ts` / `lib/recurrence.ts`** | Unchanged. Once saved, the photo entry is ranked like any typed note (severity, repeat pattern, age). |
| **Playwright (E2E)** | Drove the real UI against the real runner: `eval/e2e_vision_intake.py` → 23/23 checks, screenshots in `docs/shots/vision-*.png`. |

## 5. Prompt (prompt v1)

Full text: [`tools/visionpsy/prompt.md`](../tools/visionpsy/prompt.md). Output schema:
[`tools/visionpsy/schema.json`](../tools/visionpsy/schema.json). The image is sent **first**, then the
text (qvac's usage rule). `enable_thinking=false` is applied by `--jinja` (non-thinking chat template).

What changed while tuning v1 on `E1_hmi_overheat.png` and `E3_handwritten_ko.png` (same greedy run each time):

1. **First draft** returned `has_handover=false` for an alarm screen, put the line name
   (`PT-2 ENGINE ASSEMBLY`) in `equipment` and `OP-140` in `station`, and tagged a servo-overheat
   alarm `kind=safety`. → `has_handover`, `equipment` vs `station` and `kind` rules were rewritten.
2. **Korean glossary added** (`리크테스트 불량 = leak test reject`, `조치중 = monitoring`, `확인 필요 = ambiguous`, …)
   and "never write the word none" — before that the model wrote `"symptom": "none"` and
   `"station": "STATION: OP-210"`.
3. **Two text-only few-shot mappings** (a Korean handwritten note → JSON, a pressure gauge → `has_handover=false`)
   fixed the status mapping on E3 (`open → monitoring`) and stopped the evidence field echoing labels.

## 6. Measured behaviour (VisionPsy2-850M, q4_k_m-imat, CPU)

Full run: `eval/results-850M.json` (12 synthetic images, `RelayBench-Vision` v1.0).

| Metric | Value |
| --- | --- |
| Valid JSON | **12 / 12** (1 retry used on C3 — the first answer was not parseable) |
| `has_handover` correct | **12 / 12** (incl. the stop image N1 → `false`, all fields null) |
| Visible fields correct | **27 / 37 (73.0 %)** — 9 confident-wrong, 1 missed, 0 low-confidence wrong |
| Abstention (label says *not visible*) | **10 / 18** — 8 hallucinated, all 8 with high/medium confidence |
| `kind` correct | 7 / 11 |
| Silent errors (wrong **and** confident, or hallucinated) | **17** — each one is exactly what the review gate forces a person to look at; **auto-accepted: 0** |
| Latency, all 12 images | median **36.9 s**, mean **40.8 s**, max **113.6 s** (shared 4-vCPU container; two images hit `attempts=2`) |
| Quiet-time runs during prompt tuning | 15–27 s / image (e.g. E1 18.0 s, E3 17.8 s, E1 demo image 15.0 s) |
| Peak RSS (`llama-mtmd-cli`, VmHWM) | **1,281.5 MB** max (range 1,137–1,282 MB); 490M: 866–870 MB |
| Model load + image encode | ~2–3 s of each run (single image ≤1024 tokens) |
| Network requests during inference | **0** (loopback runner; no API key) |

Per-image results: see [`RESULTS.md`](../RESULTS.md) and the raw `eval/results-850M.json`.

## 7. 490M — why the app ships 850M

`eval/results-490M.json` (subset E1, E3, same prompt v1): **0 / 2 valid JSON even after the retry**.
The 490M answer nested `confidence` inside `evidence`, never closed the object, echoed values from
the prompt's example (`CV-07`, `jam`) and returned `"status": "active"`. With a schema this tight it
cannot be trusted as the reader without another prompt-tuning pass, and it is only ~2× faster
(24 s vs 27 s on E1 at the same load, 0.87 GB vs 1.24 GB peak). The app therefore pins 850M and keeps
the 490M GGUF only as a comparison artifact.

## 8. Reproduce

```bash
# 1. weights + binary (see §2, §3)
export VISIONPSY_LLAMA_DIR=/path/to/llama-b11938-bin/llama-b11938
export VISIONPSY_MODELS_DIR=/path/to/models           # contains 850M/ and 490M/

# 2. one image → JSON on stdout
python3 tools/visionpsy/extract.py --image eval/RelayBench-Vision/images/E1_hmi_overheat.png

# 3. the whole benchmark (writes eval/results-850M.json)
python3 tools/visionpsy/run_eval.py --model 850M --out eval/results-850M.json

# 4. local runner for the app (127.0.0.1:8765)
python3 tools/visionpsy/serve.py

# 5. app + E2E (needs the runner above and the app on :3100)
npm ci && npm run build && npx next start -p 3100
python3 eval/e2e_vision_intake.py     # 23 checks, screenshots → docs/shots/vision-*.png
```

Unit tests: `npm test` (20 TS tests, 8 of them for the vision gate) and
`python3 -m unittest tools/visionpsy/test_validate.py` (7 tests).
