# Setup: step 1 (auth and security base)

Code and tests are in the repo. The steps below are **dashboard work only you can do**. Each one maps to a done criterion.

## Environment variables

Only `VITE_*` variables reach the browser. **Never give a secret the `VITE_` prefix.**

| Variable | Where it lives | Public? |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env.local` (local), Vercel env (Preview → dev project, Production → prod project) | Public |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | same as above | Public (safe only because of RLS) |
| `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` / `_SECRET` | `supabase/.env` (gitignored, local stack only) | Server-only |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | GitHub Environments `dev` and `prod` → *secrets* | Server-only |
| `SUPABASE_PROJECT_REF` | GitHub Environments `dev` and `prod` → *variables* | Not secret |
| Supabase **secret key** | **Nowhere in step 1.** Later: Edge Function secrets only. **Never in Vercel.** | Server-only |

Local `.env.local`, with values from `pnpm exec supabase status`:

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY from status>
```

## 1. Supabase projects (dev and prod, separate: SPEC §4)

In **both** projects:

- [ ] *Authentication → Sign In / Providers*: enable **Google**. **Disable** email, phone and anonymous sign-ins in **prod**. Dev keeps email/password for automated test users only.
- [ ] *Authentication → Multi-Factor*: TOTP enroll and verify **on**.
- [ ] *Authentication → Sessions / JWT*: access token expiry **900 s**, refresh token rotation **on**, reuse interval **10 s**.
- [ ] *Authentication → URL Configuration*: prod site URL is the **exact** production URL, with no wildcards. Dev allows `http://localhost:5173` and the Vercel preview pattern.
- [ ] *Settings → API Keys*: use the **publishable** key in Vercel. Never copy the secret key anywhere.
- [ ] Add your email to the allowlist (`docs/runbooks/allowlist.md`) **before** your first sign-in.

## 2. Google OAuth client

- [ ] Google Cloud Console → OAuth client (Web). Authorized redirect URI: `https://<ref>.supabase.co/auth/v1/callback`, one per project.
- [ ] Consent screen scopes: `openid`, `email` and `profile` only.

## 3. Vercel

- [ ] Import the repo. Production env → **prod** project values. Preview env → **dev** project values.
- [ ] *Settings → Deployment Protection*: protect **Preview** deployments.
- [ ] After deploying, check the headers at securityheaders.com (target grade **A**).

## 4. GitHub

- [ ] Create environments `dev` and `prod`. Add **Required reviewers: you** on `prod`.
- [ ] *Settings → Code security*: **Secret scanning** and **Push protection** on. Dependabot alerts on.
- [ ] Branch protection on `main`: require PRs, and require these checks: `static`, `database`, `secrets`, `e2e`, `bundle`. No direct pushes.

## 5. First sign-in (owner)

- [ ] Sign in with Google → enroll TOTP on your phone → **Security → Add backup authenticator** in your password manager (`docs/runbooks/mfa-recovery.md`).

## Open items for later steps

- **E2E sign-in with Google + TOTP** can't be automated against real Google. Proposed approach: E2E runs against the **dev** project with a seeded, allowlisted test user (email/password exists only in dev) plus a TOTP secret stored as a CI secret. Needs your OK in the Finances step.
- **Session time-box and inactivity timeout** need the Supabase Pro plan. On Free, the 15-minute access token plus global sign-out is the control.
- **Backups (SPEC §4)** are not part of step 1 and must not slip past v1.
