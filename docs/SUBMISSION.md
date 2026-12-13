# Submission checklist — Amplify Your Ideas (due 2027-01-16 16:59 KST)

Everything in this folder is finished except the steps that need your own accounts. Those are below,
in the order the contest expects them. The judging page requires each of the eight items; this list
maps each one to where it lives.

| Requirement | Where it is | Who does it |
| --- | --- | --- |
| 1. Amplify skill in the Agent Toolkit | `.claude/skills/aws-amplify` (committed) + `docs/AGENT-TOOLKIT.md` | Screenshot the install command (step 3 below) |
| 2. Deployed on AWS Amplify (free tier) | `amplify.jsonc` + `migrations/` | You: `aws amplifygen3 deploy` |
| 3. Live public URL | — | You, after deploy |
| 4. Public GitHub repo with README | this folder | You: create the repo and push |
| 5. Demo video, under 3 minutes | `media/relay-demo.mp4` (1:42, English captions) | Upload to YouTube (unlisted is fine) or Vimeo |
| 6. Article, 500+ words | `article.md` | Paste into the Builder Center project |
| 7. Category tag | `#workplace-efficiency` | Pick it on the project |
| 8. Original app, not published before | — | Nothing to do (first publication is this entry) |

## 1. Push the repository

```bash
cd work/contests/2027-AWS-Amplify-Your-Ideas
git init
git add .
git commit -m "Relay: shift handover for the plant floor (AWS Amplify Gen 3)"
gh repo create relay-handover --public --source=. --push
```

Check before the first push: `git status` must not list `node_modules/`, `.next/`, `.secrets/`,
`amplify.local.json`, `media/raw/`. They are in `.gitignore`.

## 2. AWS account, skill, deploy

```bash
aws login                      # opens the browser; 12-hour credentials, renewable 90 days
aws agent-toolkit add-skill --skill-name aws-amplify   # ← screenshot this for requirement 1
aws amplifygen3 deploy         # preview environment; creates the app, backend, migrations
```

The first deploy waits while the database is created (up to an hour). It prints:

```
Visit: https://preview-xxxx--relay.amplify.app
```

Open that URL, create an account, log one note, and confirm the brief and the radar move. Then, only
if that looks right:

```bash
aws amplifygen3 deploy --env production
```

Production prints `https://relay.amplify.app`. If the site loads but sign-in fails, check that
`backend.auth` in `amplify.jsonc` still has `emailAndPassword.enabled: true` (a `backend.auth` block
replaces the defaults wholesale).

**What to screenshot for requirement 1:** the terminal output of the `add-skill` command, plus a
shot of `.claude/skills/aws-amplify/SKILL.md` open in the repo. Together they show the skill was
installed and used.

## 3. Video

`media/relay-demo.mp4` — 102 seconds, 1600×900, English narration and burned-in captions, no
personal footage: a real Chromium session against `next start`, recorded with Playwright and cut with
ffmpeg. Upload it as **unlisted on YouTube** (easiest for judges) and keep the link.

## 4. Article

`article.md` is the submission text (~1,400 words). It covers every part the rules ask for:
overview, problem, "aha" moment, the resource that helped, lessons, and running cost. Two things to do
before pasting it:

1. Replace the three placeholders at the top — `[Live app]`, `[GitHub repo]`, `[Demo video]` — with
the real URLs.
2. Read the opening two paragraphs once: "I build cars for a living, on rotating shifts" should sound
like you, and you may want to add one real detail from your own line.

## 5. Project page

On builder.aws.com: create the project, paste the article, add:
- Live app URL (production),
- GitHub URL,
- Video URL,
- Category tag `#workplace-efficiency`,
- A screenshot: `media/thumbnail.png` or `docs/shots/01-today.png`.

Deadline: **2027-01-15 23:59 PT = 2027-01-16 16:59 KST**. Don't leave it to the last hour — the
first deploy can take up to an hour by itself.

## If something fails at deploy

- `MIGRATION_FAILED` — read the message; the migration is a single file and is applied in one
  transaction, so a failure changes nothing. Fix the SQL in place only while nothing has applied it.
- `every app needs a web frontend` — `amplify.jsonc` must keep both `deploy` and `backend` blocks.
- Sign-in returns `EMAIL_PASSWORD_DISABLED` — put `emailAndPassword: { enabled: true }` back in
  `backend.auth`.
- The page loads but data does not save — the build did not inline `AMPLIFY_BACKEND_URL`; check
  `next.config.ts` still lists both env values, redeploy.
