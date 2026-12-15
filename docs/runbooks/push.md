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

## 5. Scheduled reminders (once per project)

Every minute, `pg_cron` asks `send-push` to send the dose and appointment reminders that are due. It needs two Vault secrets; until both exist it does nothing.

1. **A dedicated secret key.** Supabase → Settings → **API Keys** → Secret keys → **New secret key**, named `reminders`. Its own key means you can rotate it without touching anything else.
2. **Vault.** Supabase → **Integrations → Vault** → *Add new secret*, twice:

   | Name | Value |
   |---|---|
   | `project_url` | `https://<project-ref>.supabase.co` (Settings → API → Project URL) |
   | `reminders_secret_key` | the `reminders` secret key from step 1 |

   Use the Vault screen, not the SQL editor: the editor keeps query history, and the key would stay in it.
3. **Check it runs.** Wait two minutes, then in the SQL editor:

   ```sql
   select created, status_code, content from net._http_response order by id desc limit 3;
   ```

   Expect `200` and `{"reminders":0,"sent":0,...}` when nothing is due.

What gets sent, all with generic text:
- **Doses:** at the due time, if still pending. Several at the same time make one notification ("2 medications due at 08:00").
- **Appointments:** at each *remind before* time of the appointment (1 day and 1 hour by default), "Appointment tomorrow at 10:15".
- A reminder more than 30 minutes late is skipped, not sent late. Each one is sent once.

## Rotating the keys

**The `reminders` secret key:** create a new one, update `reminders_secret_key` in Vault, then delete the old key.

**VAPID:**

Generate a new pair and replace all three secrets plus `VITE_VAPID_PUBLIC_KEY`.
Every device's subscription is tied to the old public key, so turn reminders off and on again on each device.
