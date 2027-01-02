# Relay — the shift handover that survives the shift change

Relay is a handover system for people who work rotating shifts on a plant floor. A technician logs
what happened in plain language, Relay structures it, keeps every unfinished item on a carry-over
ledger, and writes the brief the incoming shift reads at the gate. It also counts how often the same
failure comes back — and how often it was "closed" with a reset.

Built on **AWS Amplify Gen 3** (managed Postgres, sign-in, row level security, one-command deploy),
with the **Amplify skill** from the Agent Toolkit for AWS.

![Relay handover screen](docs/shots/01-today.png)

- **App:** Relay (`amplify.jsonc` in this repo)
- **Live app:** https://relay-r1oz7v.amplify.app (AWS Amplify Gen 3, production environment, ap-southeast-2)
- **Category:** `#workplace-efficiency`
- **Demo video:** https://youtu.be/VNL_RZZZIK8 — 1:52, English narration and captions, closing with the entry line for the Amplify Your Ideas hackathon (file: [`media/relay-demo.mp4`](media/relay-demo.mp4))
- **Article:** [`article.md`](article.md)
- **Built with the Amplify skill from the Agent Toolkit for AWS:** [`docs/AGENT-TOOLKIT.md`](docs/AGENT-TOOLKIT.md)

![Relay demonstration thumbnail](media/thumbnail.png)

## Relay Vision Intake — Tether VisionPsy Hackathon (branch `visionpsy`)

This branch adds a photo intake to Relay: **HMI alarm screen, work order or handwritten shift note →
VisionPsy2-850M on the technician's own CPU → six-field card with evidence and confidence → human
confirm/correct gate → the existing ledger, recurrence radar and handover brief.**

- "The model proposes, the technician disposes": Save stays locked until every field is confirmed
  (`lib/vision.ts` → `gateReview`); anything the person changes is stored as a correction
  (`model value → human value`), and a photo with no handover content creates nothing.
- Runs on **stock llama.cpp (b11938) CPU only** — `qvac/VisionPsy2-850M-GGUF` `q4_k_m-imat` + `mmproj-q8`
  = 577 MB, greedy, non-thinking, **$0, no API key, no network call during inference**.
- Package: [`docs/VISIONPSY.md`](docs/VISIONPSY.md) (device, hashes, commands, prompt, per-tool roles),
  [`RESULTS.md`](RESULTS.md) (3 examples incl. a blurry/redacted one + 12-image benchmark),
  [`REUSED.md`](REUSED.md) (Relay v1 vs hackathon work), [`SUBMISSION_DRAFT.md`](SUBMISSION_DRAFT.md).
- Raw results: [`eval/results-850M.json`](eval/results-850M.json) · dataset + generator:
  [`eval/RelayBench-Vision/`](eval/RelayBench-Vision/) · E2E: [`eval/e2e_results.json`](eval/e2e_results.json)
  (23/23) · screenshots: `docs/shots/vision-1-review-locked.png` … `vision-9-handover.png`.

> The AWS Amplify Your Ideas submission lives on branch `amplify-your-ideas` @ `8eea521` with its live
> app and demo video frozen; this branch does not change it.

### Run Vision Intake

```bash
# 1. weights + llama.cpp b11938 (see docs/VISIONPSY.md §2–§3 for hashes and the prebuilt archive)
export VISIONPSY_LLAMA_DIR=/path/to/llama-b11938-bin/llama-b11938
export VISIONPSY_MODELS_DIR=/path/to/models        # 850M/VisionPsy2-850M-q4_k_m-imat.gguf + mmproj-…-q8.gguf

# 2. local runner (loopback only: 127.0.0.1:8765)
python3 tools/visionpsy/serve.py

# 3. app (other terminal) — Shift log → "From a photo" → sample → Read with VisionPsy2
npm ci && npm run dev                              # http://localhost:3000

# 4. benchmark + tests
python3 tools/visionpsy/run_eval.py --model 850M --out eval/results-850M.json
npm test && python3 -m unittest tools/visionpsy/test_validate.py
```

What it measures on this container (4 vCPU, 3.8 GB RAM, no GPU): 12/12 valid JSON, `has_handover`
12/12, visible fields 27/37 (73.0 %), abstention 10/18, **0 auto-accepted model values**, median
36.9 s/image (quiet runs 15–27 s), peak 1,281.5 MB RAM.

## The problem it solves

On a line that runs three shifts a day, the most important information of the day is a ten-minute
conversation at the gate. Then it is gone. The next shift starts from what someone remembers:

- an intermittent defect is re-diagnosed from zero, sometimes three times in one week;
- a real fix ("the transducer is drifting, it needs a swap") is closed as "monitoring" and never
  reaches the person who could book the maintenance window;
- a safety hazard found at 03:00 disappears because the day shift only reads the quality board.

Paper handover sheets exist, but they are written for the record, not for the next person. Relay is
written for the next person: **four checks for the first ten minutes**, the ledger of what is still
open, and the repeat patterns nobody was counting.

## What it does

| Feature | What it actually does |
| --- | --- |
| **Structured capture** | One text box. Equipment (`OP-140`), station (`OP-210`), defect (`torque drift`, `jam`, `누유`), severity and status are extracted as you type, in English or Korean shorthand. |
| **Handover brief** | Ranks every open item by severity, repeat count and how many shift changes it has survived. The top four become "First 10 minutes"; the rest stay on the ledger. |
| **Carry-over ledger** | Open items persist across shifts until someone closes them with a cause, not just a fix. Age is counted in shift changes. |
| **Recurrence radar** | Groups notes that describe the same failure even when the wording changes, and counts temporary closes (`monitor`, `reset`, `bypass`, `watch`). |
| **Readiness score** | 0–100, from open items, open repeat patterns, oldest carry-over and line-stop risk. |
| **Message preview / copy** | The same brief as plain text for the group chat or a printed handover sheet. |
| **Works offline-first** | Parsing, clustering and the brief run in the browser, so capture still works where the plant Wi-Fi does not. The backend is the system of record, not a dependency for typing. |
| **Photo intake (`visionpsy` branch)** | Photo → VisionPsy2-850M (local llama.cpp CPU) → six fields with evidence quotes and confidence → locked until a person confirms/corrects each field → ledger + brief. See [`docs/VISIONPSY.md`](docs/VISIONPSY.md). |

## Architecture

```
Next.js 16 (App Router, TypeScript)  ── deployed by Amplify Gen 3
        │
        ├── lib/parser.ts        deterministic note → {equipment, station, defect, severity, status}
        ├── lib/recurrence.ts    similarity + pattern clustering, temporary-close detection
        ├── lib/brief.ts         ranking, readiness, plain-text brief
        ├── lib/store.ts         LocalRepo (browser) | CloudRepo (Amplify Data API)
        │
        └── Amplify backend: managed PostgreSQL 17 + auth + Data API
                 ├── public.shifts   (owner_id text, RLS: owner only)
                 ├── public.entries  (owner_id text, RLS: owner only)
                 └── migrations/     the only schema any command applies
```

- **No AI service is required for the core loop.** The parser and the radar are deterministic and
  inspectable (see `lib/` and `tests/`), which is a product decision: a note must never wait on a
  network round trip, and a technician must be able to see why an item ranked first.
- **Optional local vision reader (`visionpsy` branch):** `components/vision-intake.tsx` →
  `lib/vision-runner.ts` → `tools/visionpsy/serve.py` (127.0.0.1:8765) → llama.cpp b11938 +
  VisionPsy2-850M. The model only proposes; `lib/vision.ts` locks save until a human confirms, and
  records every correction on the entry (`Entry.vision`).
- **Recurrence** scores word overlap (Jaccard 55%), same equipment (22%), same defect (20%) and same
  station (10%); two notes join one pattern at 50% or more.
- **Cloud path:** the browser client is `@aws-amplifygen3/backend-client-js`. It sends the signed-in
  user's JWT, and Postgres row level security decides what that user can read. The client never
  sends an owner id.
- **Local path:** with no backend attached (or before sign-in), the same ledger is stored in the
  browser and seeded with twelve shifts of sample notes, so the app is usable the moment it loads.

## Run it

Requirements: Node.js 24+, npm.

```bash
npm ci
npm run dev          # http://localhost:3000 — local workspace, no backend needed
npm test             # parser / recurrence / brief unit tests (node:test via tsx)
npm run build        # production build
```

The local workspace seeds itself on first load. "Reset sample data" lives in the account panel
(`components/auth-modal.tsx`); the seed generator is `lib/seed.ts`.

### With the Amplify backend (optional locally, required for cloud sync)

The backend runs in Docker (or Finch) through the Amplify CLI:

```bash
aws amplifygen3 local run            # backend + dev server, applies migrations/
aws amplifygen3 local migration list # confirm nothing is pending
```

Attach an existing deployment's backend to a local dev server by setting `AMPLIFY_BACKEND_URL` and
`AMPLIFY_BACKEND_PUBLISHABLE_KEY` (both are safe in browser code; they only grant `anon`/the signed-in
user's role).

## Deploy to AWS Amplify

```bash
aws amplifygen3 deploy                 # preview environment, creates the app + backend
aws amplifygen3 deploy --env production
```

`amplify.jsonc` holds the build (`npm ci` → `npx @aws-amplifygen3/adapter-nextjs`), the app name and
the auth settings:

```jsonc
"backend": {
  "auth": {
    "appName": "Relay Handover",
    "emailAndPassword": { "enabled": true, "minPasswordLength": 8 }
  }
}
```

Commit `amplify.jsonc` and `migrations/`. Do **not** commit `.secrets/` or `amplify.local.json`
(both are in `.gitignore`).

First deploy creates the database and applies `migrations/20261213070000_create_relay_tables.sql`,
which creates both tables with their grants, row level security and owner-only policies. A new
account starts on the sample floor and can sign in with email + password; email verification is off
in this build, so sign-up returns a session immediately.

## Agent Toolkit for AWS

The app was built with the Amplify skill installed in the Agent Toolkit for AWS (it is committed at
[`.claude/skills/aws-amplify`](.claude/skills/aws-amplify) for inspection):

```bash
aws agent-toolkit add-skill --skill-name aws-amplify
```

`aws amplifygen3 local init --type fullstack` printed that command as the recommended next step; the
skill's references were the source for the Gen 3 deploy shape, the migration template (grants + RLS +
policies), the browser client wiring and the auth settings in `amplify.jsonc`.

## Data model

`public.shifts` — one row per shift: `id`, `owner_id`, `area`, `shift_label`, `technician`,
`started_at`, `ended_at`.

`public.entries` — one row per note: `id`, `owner_id`, `shift_id` (FK, cascade), `body`, `kind`
(`issue|change|safety|quality|note`), `equipment`, `station`, `symptom`, `action_taken`, `status`
(`open|monitoring|closed`), `severity` (1–3), `tags text[]`, `resolution`, `occurred_at`.

Every table has `enable row level security` plus four owner-only policies and a grant to
`authenticated`; indexes exist on `(owner_id, occurred_at desc)` and `shift_id`.

## Screenshots

| | |
| --- | --- |
| ![Handover brief](docs/shots/01-today.png) | ![Shift log](docs/shots/03-log.png) |
| The brief: first ten minutes, the ledger, the watch list | One text box; equipment, station, defect and severity appear as you type |
| ![Recurrence radar](docs/shots/06-pattern-open.png) | ![Shift history](docs/shots/07-history.png) |
| Six notes, one failure — with the temporary closes counted | Twelve shifts, each with the brief it produced |

## What it costs to run

On the Amplify **Basic** plan the app is **$0/month** with no time limit: 5 vCPU-hours of hosting
compute, 100 BCU-hours of backend compute per backend, 1 GB of database storage, 1M requests and
100 GB of transfer, plus the managed firewall. The backend sleeps after five minutes without traffic
(0 BCUs) and wakes in seconds.

A handover is small: one shift is ~25 rows, one full brief is a handful of reads that run in the
browser. At 0.5 BCU minimum while awake, a technician using Relay for 30 minutes a day spends about
0.25 BCU-hours a day → **~7.5 BCU-hours a month per active user**, so the Basic allowance covers
roughly a dozen daily users before the resource pauses (it never bills on Basic). Storage is not the
constraint: twelve shifts of notes are ~10 KB, so 1 GB holds roughly 100,000 shifts. Growth beyond
that is the Pro plan at $20/month flat.

## Limits and next steps

- One owner per workspace. Supervisor/team views need a `members` table and a second RLS policy;
  the schema was kept to the smallest shape that proves the idea.
- The defect lexicon is English + Korean and tuned to engine-assembly vocabulary; a different plant
  needs its own noun list (`lib/parser.ts`), which is why the parser is data, not a model.
- No notifications yet: the brief is copied into the group chat. A daily digest via SES is the next
  step.
- The radar is intentionally conservative — it shows patterns at two or more notes and only ranks
  three or more as recurring.

## License

MIT — see [LICENSE](LICENSE). Font: Pretendard (SIL Open Font License, `public/fonts/OFL.txt`).
