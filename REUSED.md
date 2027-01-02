# REUSED — what was already there, what was prepared before 11 January, what the hackathon week adds

The organizer's rule (Tether VisionPsy Hackathon, Q&A 2026-12-21 and the detail page):

> "From 11 to 17 January, build something new or make a meaningful improvement to an existing project.
> You can't submit an earlier project unchanged." · "Yes, you can … test VisionPsy2, prepare datasets and
> build a prototype before 11 January. In your submission, list what you reused and show what you built
> or meaningfully improved from 11 to 17 January."

This file keeps that line explicit. **Everything committed up to 2027-01-02 on this branch (`visionpsy`)
is preparation.** Commits dated 11–17 January 2027 will be appended below with their hashes before the
submission is filed.

## A. Reused — already existed before this hackathon (Relay v1, 13–31 Dec 2026)

Frozen submission of Relay for *AWS Amplify Your Ideas*: branch `amplify-your-ideas` @ `8eea521`
(live app `relay-r1oz7v.amplify.app`, demo video `VNL_RZZZIK8`). **That branch, its live app and its
video were not touched**; the hackathon work lives on the new branch `visionpsy` only.

| Reused file(s) | What it is |
| --- | --- |
| `lib/parser.ts` | Deterministic English/Korean shorthand parser: equipment (`OP-140`), station, defect word, severity, status, action |
| `lib/recurrence.ts` | Similarity + repeat-pattern clustering, temporary-close detection ("monitoring", "bypass", "reset") |
| `lib/brief.ts` | Ranking (severity · repeat count · age), First 10 minutes, readiness score, plain-text brief |
| `lib/store.ts`, `lib/backend.ts` | `LocalRepo` (browser) / `CloudRepo` (Amplify Gen 3 Data API + Postgres RLS) |
| `lib/seed.ts` | 12 shifts of fictional engine-line notes (OP-140, OP-210, CV-07, LK-03, VN-05, ROB-12, PR-210 …) |
| `components/relay-app.tsx`, `components/views/*`, `components/icons.tsx`, `app/globals.css` | The whole Relay UI: Handover, Shift log, Recurrence radar, Shift history, design tokens |
| `tests/parser.test.ts`, `tests/brief.test.ts` | 12 existing unit tests |
| `migrations/`, `amplify.jsonc`, `LICENSE`, `docs/shots/01-today.png` … | Backend schema, deploy config, MIT licence, existing screenshots |
| `README.md`, `article.md` | Relay v1 documentation |

Relay v1 had **no model at all** — a note could only enter the ledger by typing.

## B. Prepared before 11 January (this branch, 2027-01-02)

Allowed preparation: *test VisionPsy2, prepare datasets, build a prototype*.

| Area | Files | Commit |
| --- | --- | --- |
| Vision benchmark (12 synthetic images + labels + generator) | `eval/RelayBench-Vision/generate.py`, `labels.json`, `images/`, `fonts/` (OFL Korean handwriting) | (initial commit `visionpsy`, 2027-01-02) |
| VisionPsy2 local runner on llama.cpp CPU | `tools/visionpsy/prompt.md` (v1), `schema.json`, `validate.py`, `extract.py`, `serve.py`, `run_eval.py`, `test_validate.py` | same |
| Measured baseline (850M full 12 images, 490M subset) | `eval/results-850M.json`, `eval/results-490M.json` | same |
| Prototype of the photo intake in Relay | `lib/vision.ts`, `lib/vision-runner.ts`, `components/vision-intake.tsx`, wiring in `components/views/log.tsx` + `components/relay-app.tsx`, `lib/types.ts` (`EntryVision`), `app/globals.css` | same |
| Tests + E2E + screenshots | `tests/vision.test.ts` (8 tests), `eval/e2e_vision_intake.py`, `eval/e2e_results.json`, `docs/shots/vision-1…9.png` | same |
| Docs | `docs/VISIONPSY.md`, `RESULTS.md`, `SUBMISSION_DRAFT.md`, `REUSED.md`, `README.md` (Vision Intake section), `eval/RelayBench-Vision/README.md` | same |

Measured on this prototype already: llama.cpp b11938 CPU run of VisionPsy2-850M (q4_k_m-imat + mmproj-q8,
577.3 MB) on 4 vCPU / 3.8 GB RAM, no GPU — 12/12 valid JSON, 27/37 visible fields correct (73.0 %),
abstention 10/18, **0 auto-accepted values**, median 36.9 s/image, peak 1,281.5 MB (`eval/results-850M.json`);
E2E 23/23 checks with the real runner (`eval/e2e_results.json`).

## C. Built or improved during the hackathon week (11–17 January 2027)

_To be filled as the commits land (dates + hashes + one line each)._ Planned scope:

- Final prompt pass and fresh evaluation run on the frozen dataset (850M + 490M subset) → final `RESULTS.md`.
- Polish of the photo intake (error states, evidence display, correction record) with hackathon commits.
- `docs/VISIONPSY.md` final numbers, 2-minute demo video, DoraHacks submission form.

Nothing from section B is presented as hackathon-week work; section C is written only after the
submission window opens (2027-01-11 21:00 KST).
