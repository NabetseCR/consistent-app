# Setup: step 1 (auth and security base)

Code and tests are in the repo. The steps below are **dashboard work only the owner can do**. All of them were completed and verified on 2026-12-11. Keep this file as the checklist for rebuilding the environment, or for a second environment later.

Production: https://consistent-app.vercel.app

## Environment variables

Only `VITE_*` variables reach the browser. **Never give a secret the `VITE_` prefix.**

| Variable | Where it lives | Public? |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env.local` (local), Vercel env (Preview → dev project, Production → prod project) | Public |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | same as above | Public (safe only because of RLS) |
| `ENABLE_EXPERIMENTAL_COREPACK=1` | Vercel env (Production and Preview) | Public. Makes Vercel use the pnpm version pinned in `packageManager`. |
| `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` / `_SECRET` | `supabase/.env` (gitignored, local stack only) | Server-only |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | GitHub Environments `dev` and `prod` → *secrets* | Server-only |
| `SUPABASE_PROJECT_REF` | GitHub Environments `dev` and `prod` → *variables* | Not secret |
| Supabase **secret key** | Edge Functions read it from the built-in `SUPABASE_SECRET_KEYS`; never set by hand. **Never in Vercel.** | Server-only |
| `VAPID_PRIVATE_KEY` | Supabase → Edge Functions → Secrets, per project (dev, prod). See `docs/runbooks/push.md` | **Server-only** |
| `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` | same place as above | Public / not secret |
| `project_url`, `reminders_secret_key` | Supabase → Integrations → **Vault**, per project. The key is a dedicated secret key named `reminders`. See `docs/runbooks/push.md` | **Server-only** (the key) |
| `VITE_VAPID_PUBLIC_KEY` | Vercel env (Preview → dev key, Production → prod key) | Public: the same value as that project's `VAPID_PUBLIC_KEY` |
| `SUPABASE_DB_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | GitHub Environment `backup` → *secrets*. See `docs/runbooks/backups.md` | **Server-only** |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `AGE_RECIPIENT` | GitHub Environment `backup` → *variables* | Not secret (`AGE_RECIPIENT` is the age **public** key) |
| age **private** key | Only the owner's password manager. Never in CI. | **Secret** |

Vercel refuses to store `VITE_*` variables as *Secret*, which is correct: they are compiled into the bundle. Store them as plain config.

## Local secret scanning (pre-commit hook)

`pnpm install` points git at `.githooks/`, whose `pre-commit` runs gitleaks with `.gitleaks.toml` on the staged changes and **refuses the commit** if it finds a secret. It uses a native `gitleaks` when installed, otherwise the pinned Docker image, and refuses the commit if neither is available.

Why it exists: on 2026-12-11 a committed fake `sb_secret_` key was **not** blocked by GitHub push protection and raised **no** GitHub secret-scanning alert. CI gitleaks caught it, but only after it was public. A real key would have needed rotating.

Local `.env.local`, with values from `pnpm exec supabase status`:

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY from status>
```

## 1. Supabase projects (dev and prod, separate: SPEC §4)

Schema changes reach both projects **only** through `.github/workflows/deploy-db.yml` (dev first, then prod after manual approval). Never run migrations from the dashboard.

In **both** projects:

- [x] *Authentication → Sign In / Providers*: **Google** on, using that environment's own Google client. Phone and anonymous sign-ins off. **Allow new users to sign up** stays on: the allowlist trigger is the gate.
- [x] *Authentication → Multi-Factor*: TOTP enroll and verify **on**.
- [x] *Authentication → Sign In / Providers*: **Email off in both** dev and prod. Hosted projects are Google-only; E2E tests use a password test user that exists only in the local stack (decision F3, step 2).
- [x] *Authentication → Sessions / JWT*: access token expiry **900 s**, refresh token rotation **on**, reuse interval **10 s**.
- [x] *Authentication → URL Configuration*:
  - **prod**: Site URL and the only redirect URL are `https://consistent-app.vercel.app`.
  - **dev**: Site URL `http://localhost:5173`; redirects `http://localhost:5173`, `http://127.0.0.1:5173`, `https://consistent-app-*-nabetsecrs-projects.vercel.app/**`.
- [x] *Settings → API Keys*: the **publishable** key goes in Vercel. Never copy the secret key anywhere.
- [x] Owner email added to `private.allowed_emails` (`docs/runbooks/allowlist.md`) **before** the first sign-in.
- [x] *Advisors → Security Advisor*: no errors.

## 2. Google OAuth (Google Cloud Console → Google Auth Platform)

- [x] One **Web** client per environment (`ConsistentApp dev`, `ConsistentApp prod`). Redirect URI `https://<ref>.supabase.co/auth/v1/callback`. No JavaScript origins.
- [x] Scopes: `openid`, `email` and `profile` only.
- [x] Publishing status: **Testing**.

> **Testing mode is NOT an allowlist for this app.** Google lets any account through when only `openid`/`email`/`profile` are requested, even in Testing. The **only** sign-up gate is the `auth.users` trigger (`private.enforce_signup_allowlist`). Verified in prod: a second Google account was rejected and created no user.

## 3. Vercel

- [x] Repo imported (GitHub access limited to this repository). Production env → **prod** values, Preview env → **dev** values.
- [x] Vercel only deploys pushes made **after** the repo is connected. Trigger the first deploy with *Deployments → ⋯ → Create Deployment → `main`*.
- [x] *Settings → Deployment Protection*: Vercel Authentication, **Standard Protection** (previews are private).
- [x] securityheaders.com grade: **A+**.

## 4. GitHub

- [x] Environments `dev` and `prod`. `prod`: required reviewer (owner), deployment branch `main` only, **Allow administrators to bypass off**.
- [x] *Settings → Security and quality → Advanced Security*: secret scanning, push protection, dependency graph, Dependabot alerts and security updates **on**.
- [x] Branch ruleset `main` (Active, empty bypass list): restrict deletions, block force pushes, require a PR, and require these checks:
  - `Lint · Typecheck · Unit tests · Audit`
  - `RLS tests (pgTAP) · API attack tests · DB lint`
  - `Secret scanning (full history)`
  - `E2E smoke (Playwright)`
  - `Build · scan bundle for secrets`
- [x] *Settings → Actions → General*: **Require approval for all external contributors** on fork PRs.

## 5. First sign-in (owner)

- [x] Signed in with Google → enrolled TOTP on the phone → **Security → Add backup authenticator** in the password manager (`docs/runbooks/mfa-recovery.md`).

## Open items for later steps

- [x] **E2E sign-in** (decided in step 2, F3; done in Finances PR 5): Playwright runs in CI against the **local** Supabase stack with seeded email/password + TOTP test users, one per parallel worker (`e2e-owner-0@test.local` … `e2e-owner-3@test.local`, allowlisted in `supabase/seed.sql`). `finances-shell.spec.ts` hands the browser a password-only (aal1) session and types a real TOTP code into the app's challenge screen; the other specs start from the aal2 session that enrolling the factor returns, so they never wait for the next 30 s code. The app itself has no password form. No test credentials exist on hosted projects or in GitHub secrets. Run locally with `pnpm db:start` then `pnpm test:e2e`.
- **Session time-box and inactivity timeout** need the Supabase Pro plan. On Free, the 15-minute access token plus global sign-out is the control.
- **Backups (SPEC §4):** nightly encrypted dump to R2. Setup and restore rehearsal: `docs/runbooks/backups.md`.
- [x] **Scoped Supabase access tokens** (done 2026-12-12): one token per GitHub environment, each limited to its own project, expiring after 1 year. Permissions, all **Read only**, which is the minimum for `supabase link` plus the IPv4 pooler lookup:
  - *Project* → Project settings
  - *Database* → Connection pooling (without it `link` silently skips the pooler and `db push` fails with "IPv6 is not supported")
  - *Application services* → API keys, API key secrets

  `db push` itself uses `SUPABASE_DB_PASSWORD`, which token permissions don't limit. Possible later hardening: drop `supabase link` and push with a pooler connection string, so GitHub needs no Supabase token at all.
