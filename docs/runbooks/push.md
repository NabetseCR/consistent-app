# Push reminders: one-time setup per project

Web Push needs a **VAPID key pair** per Supabase project (dev and prod each get their own).
The private key signs every push. Anyone holding it can send notifications to your devices, so it lives **only** in Edge Function secrets.

## 1. Generate a key pair (once per project)

```powershell
pnpm dlx web-push generate-vapid-keys
```

Keep the output in your password manager. Do not paste it into chat, issues or commits.

## 2. Set the Edge Function secrets

Supabase dashboard → the project → **Edge Functions → Secrets**. Add:

| Name | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | the public key |
| `VAPID_PRIVATE_KEY` | the private key |
| `VAPID_SUBJECT` | `https://consistent-app.vercel.app` (push services use it to contact the sender) |

Secrets apply immediately; no redeploy needed. The `send-push` function itself is deployed by the *Deploy database migrations and Edge Functions* workflow after each merge to main.

## 3. Give the app the public key

Vercel → project → Settings → Environment Variables: `VITE_VAPID_PUBLIC_KEY` = the **public** key.
Production uses the prod key; Preview uses the dev key. Redeploy for it to take effect.

Locally, add the dev (or a local-only) public key to `.env.local`, and the full pair to `supabase/functions/.env` (gitignored).

## 4. Turn reminders on, on the iPhone

Push works on iOS 16.4+ **only in the installed app**: Safari → Share → *Add to Home Screen*, then open it from the Home Screen.
Home → **Reminders** → *Turn on reminders* → allow notifications → *Send a test*.

## Rotating the keys

Generate a new pair and replace all three secrets plus `VITE_VAPID_PUBLIC_KEY`.
Every device's subscription is tied to the old public key, so turn reminders off and on again on each device.
