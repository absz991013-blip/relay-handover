# Agent Toolkit for AWS — how Relay was built with the Amplify skill

## Install the skill

```bash
aws agent-toolkit add-skill --skill-name aws-amplify
```

Run in the project on the build machine (AWS CLI 2.43.7):

```
$ aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code
Installed aws-amplify (v3) to Claude Code — ~/.claude/skills.

$ aws agent-toolkit list-installed-skills
{
    "skills": [
        {
            "agent": "Claude Code",
            "name": "aws-amplify",
            "path": "~/.claude/skills/aws-amplify/SKILL.md"
        }
    ]
}
```

The same command is what `aws amplifygen3 local init --type fullstack` prints as the recommended next
step after scaffolding:

```
Installing @aws-amplifygen3/backend-client-js, @aws-amplifygen3/auth-js, @aws-amplifygen3/postgrest-js, @aws-amplifygen3/db-js...
Using an AI coding agent? Install the Amplify Gen 3 skill so the agent knows the Gen 3 commands and config:
  aws agent-toolkit add-skill --skill-name aws-amplify
{"ok": true, "data": {"app": "relay", "type": "fullstack", "config": "amplify.jsonc (created)", ...}}
```

The installed skill files (v3) are committed at
[`.claude/skills/aws-amplify`](../.claude/skills/aws-amplify) so the submission can be checked
without an AWS account (SKILL.md + 98 references).

## What the skill was used for

| Relay artifact | Skill reference that decided it |
| --- | --- |
| `amplify.jsonc` (deploy block, `backend.auth`) | `core-app.md`, `backend-auth-config.md` — a `backend.auth` block replaces the defaults whole, so `emailAndPassword` must stay in it |
| `migrations/20261213070000_create_relay_tables.sql` | `backend-migrations-create.md` — table + index + `enable row level security` + four owner policies + grant to `authenticated`, in one file; owner column is `text default auth.uid()` |
| `lib/backend.ts`, `lib/store.ts` | `backend-sdk-client.md`, `backend-page-with-login.md` — `createClient(url, key)` in browser code, URL/key inlined by `next.config.ts`, call only from an effect |
| `next.config.ts` | `backend-page-with-login.md` §4 — Next.js needs the two `AMPLIFY_BACKEND_*` values in `env` with the `!` assertion for `next build` |
| Sign-in / sign-up UI | `backend-sdk-auth.md`, `backend-auth-signup-email.md` — `auth.signUp.email`, `auth.signIn.email`, `auth.getSession`; verification is off by default |
| `amplifygen3 deploy` order | `backend-start.md`, `backend-deploy.md` — local init → migrations → deploy to preview, production only after checking preview |

## Verification performed in this workspace

- `aws amplifygen3 local init --type fullstack --app relay` → created `amplify.jsonc`, `migrations/`,
  `.secrets/`, installed `@aws-amplifygen3/*` client packages.
- `aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code` → installed aws-amplify
  v3 (transcript above); the same files are committed under `.claude/skills/aws-amplify`.
- `npm run build` → production build passes with TypeScript checks.
- `npm run lint` → clean.
- `npm test` → 12 unit tests over the parser, recurrence and brief.
- The app was driven in a real Chromium session (log a note, brief updates, radar, history) and the
  screenshots in `docs/shots/` come from that session.

Not performed here (needs the entrant's AWS account): `aws login` and `aws amplifygen3 deploy`.
Those steps and the expected output are in the root `README.md`.
