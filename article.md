# Relay: a handover system for the people who actually run the line

*Category: #workplace-efficiency*

I build cars for a living, on rotating shifts. Before that I spent years on the other side of the
same problem: the ten minutes at shift change when one technician tells the next what happened, what
is still broken, and what to watch. That conversation is the most important knowledge transfer in
the plant, and it is the least durable one. Relay turns it into something that survives the gate.

**[Live app](https://relay-r1oz7v.amplify.app)** · **[GitHub repo](https://github.com/absz991013-blip/relay-handover/tree/amplify-your-ideas)** · **[Demo video](https://youtu.be/VNL_RZZZIK8)**

## What I built

Relay is a web app for shift handover on a production line. You write a note the way you would say
it — "OP-140 bolt runner #3 torque drifting up 5 Nm again, re-zeroed, watching" or "밤새 OP-210 링 삽입
불량 간헐 발생" — and Relay does four things with it:

1. **Structures it.** Equipment, station, defect, severity and status are extracted as you type, in
   English or Korean shorthand, on the device. No round trip, because the plant Wi-Fi has dead spots
   and a note that will not save is a note nobody writes.
2. **Keeps a carry-over ledger.** An item stays open across shifts until someone closes it with a
   cause. Age is counted in shift changes, not hours, because that is how the floor measures neglect.
3. **Writes the brief.** The incoming shift gets "First 10 minutes" — four checks ranked by severity,
   repeat count and age — then the rest of the open ledger, then the changes that must not be undone.
4. **Counts recurrence.** Notes that describe the same failure are grouped even when the wording
   changes, and every "monitor", "reset", "bypass" or "watch" is counted as a temporary close.

The whole brief also exists as plain text, because the group chat is still where people read it.

Stack: Next.js 16 on AWS Amplify Gen 3 (managed PostgreSQL, email/password sign-in, data API, row
level security), TypeScript, one CLI deploy. The parser, the clustering and the brief are
deterministic modules with unit tests; the backend is the system of record, not a dependency for
capture.

## Why it matters

A plant already records everything. What it does not do is hand the record to the next person in a
form they will read at 05:55 with a coffee in one hand.

The failure mode is specific and expensive. An intermittent defect gets diagnosed, patched and
closed as "monitoring". Three shifts later someone diagnoses it again from zero, because the note
that said *this needs a transducer swap, not a reset* was buried in a paragraph of other notes. The
line keeps running, the scrap keeps accumulating, and nobody can see the pattern because each shift
only sees its own eight hours.

Relay changes the unit of memory from "this shift" to "this open item". The first screen a
technician sees is not a log — it is a ranked list of what will bite them in the next hour, with the
history attached: *seen 5 times across 5 shifts in 3 days, closed as temporary 3 times.*

## The aha moment

My first version of the parser classified notes by looking for change words: *replaced*, *adjusted*,
*swap*. It worked, right up until I logged the most important note on the board — "OP-140 torque
drift on #3, re-zeroed again. Third time this week — this needs a transducer swap, not a reset" — and
Relay filed it as a **change**, not an issue. The item that most needed to be first in the next
shift's brief was sitting in a "changes carried forward" card, looking informational.

The bug was small; what it revealed was not. A note can describe a defect *and* an action in the
same sentence, so "what kind of note is this" cannot be decided by keyword priority. I flipped the
order: if a defect word is present, the note is about that defect, and the action is attached to it.
Then the same note moved to the top of the brief, where it had been all along in the data.

The second aha was about the ledger. My first brief showed **21 open items** and scored the floor at
5% readiness. It was accurate and useless. The problem was that I was counting everything —
including notes and change records, which belong in their own sections and are not "open" in any
actionable sense. Excluding them dropped the ledger to ten real items and turned the readiness score
into something a supervisor would act on instead of laugh at. The lesson I keep coming back to:
**a ranking is only as good as its decision to exclude.**

## The tip that saved me a week

I built this with the Amplify skill from the Agent Toolkit for AWS
(`aws agent-toolkit add-skill --skill-name aws-amplify`). The `aws amplifygen3 local init --type
fullstack` command actually prints that line as the recommended next step, which is how I found it.

What the skill gave me was not code generation — it was the exact shape of Gen 3 that I would have
got wrong from older tutorials: `amplify.jsonc` instead of `amplify/backend.ts`, `aws amplifygen3`
instead of `npx ampx`, and, most usefully, the migration template that creates a table **with** its
grants, row level security and owner-only policies in the same file. If you only take one thing from
this article: in Amplify Gen 3 a table without a grant answers 401, and a table with RLS but no
policy answers `[]`. Both look like "my app is broken" and neither is a bug. The skill's references
had the failure modes written down, and the AWS "Deploy with AI coding agents" page had the exact
command order.

## What I learned (and would do differently)

- **Deterministic beats clever for the core.** I started with the idea of an LLM writing the brief.
  The version that shipped does the opposite: rules extract, clustering ranks, a template writes.
  It is faster, it works offline, and when a technician asks "why is this first?", I can show the
  score. I would still add a model later — for summarizing a long shift into three sentences — but
  as a layer on top of an inspectable ledger, not as the ledger.
- **Design the empty state before the demo.** A signed-in account with no shifts is the first thing
  every new user (and every judge) sees. Relay ships a twelve-shift sample floor so the radar has
  something to find. Without it, the most interesting screen in the app is a blank page.
- **Measure the handover, not the app.** The number that matters is not "notes logged"; it is how
  many items survived a shift change without a cause. That is why readiness is a score with a target
  (85%) rather than a counter.
- **Write the negative tests.** My parser tests only passed after I added "does not mistake a unit
  for equipment" (`12 NM` is not machine `NM-12`) and "safety wins over the other kinds". The
  failures were all false positives, which on a factory floor means an item that gets ignored.

## What it costs to run

Relay runs on the Amplify **Basic** plan: **$0/month, no time limit.** That includes hosting, a
PostgreSQL database, auth, the data API and the managed firewall — 5 vCPU-hours of hosting compute,
100 BCU-hours of backend compute, 1 GB of database storage, 1M requests and 100 GB of transfer. When
an allowance is used up the resource pauses until the next month; Basic never bills.

The workload is tiny. One shift is about 25 rows, and the brief is computed in the browser, so the
backend only serves reads and writes. The database sleeps after five minutes idle at 0 BCUs and wakes
in seconds. At the 0.5 BCU minimum while awake, a technician who uses Relay for 30 minutes a day
spends roughly **0.25 BCU-hours a day — about 7.5 BCU-hours a month per active user**, so the Basic
allowance covers around a dozen daily users before anything pauses. Twelve shifts of notes are about
10 KB, so 1 GB of storage is roughly 100,000 shifts. Past that, Pro is $20/month flat.

There is no per-seat charge and no AI token bill in the core loop. That was deliberate: a handover
tool that gets more expensive every time someone writes a note is a tool that gets turned off.

## What is next

Supervisor views (a second RLS policy and a small `members` table), a daily SES digest for the group
chat, and a plant-specific noun list — the parser is data, so a different line only needs its own
vocabulary. The part I care about most is the one I cannot build alone: getting one real line to run
a month on Relay and comparing the repeat-issue count before and after.

---

*Built with AWS Amplify Gen 3 and the Amplify skill from the Agent Toolkit for AWS.*
