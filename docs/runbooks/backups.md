# Backups: setup, restore rehearsal and disaster restore

Every night at 03:17 UTC, `.github/workflows/backup.yml` dumps **prod** (roles, schema and the data of `auth`, `public`, `private`), checks the dump is complete, encrypts it with **age** and uploads it to a private **Cloudflare R2** bucket.

The dump includes TOTP secrets (`auth.mfa_factors`) and refresh tokens. CI only has the age **public** key: it can write backups, but it can never read them. The private key lives **only** in your password manager.

> ⚠️ If you lose the age private key, every backup is unreadable. Step 6 checks that you can decrypt.

## One-time setup

### 1. age key pair

```powershell
winget install FiloSottile.age
```

```powershell
age-keygen -o backup-key.txt
```

Save the whole file contents in your password manager as **ConsistentApp backup key**, then delete `backup-key.txt`. The `# public key: age1pq1…` line is the public key. It is long, post-quantum (the default since age 1.4.0), not secret, and goes into step 4. CI installs age 1.4.0 too; older versions, like Ubuntu's apt package, cannot encrypt to it.

### 2. R2 bucket

Cloudflare dashboard → **R2** → *Create bucket*: name `consistent-app-backups`, location Automatic.
Bucket → **Settings → Object lifecycle rules** → add a rule that deletes objects **90 days** after upload.

### 3. R2 API token

R2 → **Manage API tokens** → *Create API token*:
- Permission: **Object Read & Write**
- Scope: **only** `consistent-app-backups`

Copy the **Access Key ID** and **Secret Access Key** straight into your password manager. Copy the **Account ID** from the R2 overview page.

### 4. GitHub environment `backup`

Repo → Settings → **Environments** → *New environment* `backup`:
- **Deployment branches:** Selected branches → `main`
- **No required reviewers.** A scheduled job can't wait for an approval.

| Kind | Name | Value |
|---|---|---|
| Secret | `SUPABASE_DB_URL` | prod **Session pooler** URI (Supabase → prod → *Connect*), with the prod DB password filled in. Runners are IPv4-only, so not the direct connection. URL-encode special characters in the password. |
| Secret | `R2_ACCESS_KEY_ID` | from step 3 |
| Secret | `R2_SECRET_ACCESS_KEY` | from step 3 |
| Variable | `R2_ACCOUNT_ID` | from step 3 |
| Variable | `R2_BUCKET` | `consistent-app-backups` |
| Variable | `AGE_RECIPIENT` | the `age1…` public key |

No Supabase access token is involved: the job never calls the Management API.

### 5. First run

Actions → **Back up prod database** → *Run workflow* on `main`. The last step prints the uploaded size. In R2, the object is at `prod/YYYY/MM/consistent-app-prod-<timestamp>.tar.gz.age`.

If a scheduled run fails, GitHub emails whoever last changed the `cron` line. GitHub also turns off scheduled workflows in public repos after 60 days without repo activity, and emails a warning first.

### 6. Restore rehearsal (SPEC acceptance 21)

This restores into a **blank local Supabase stack**, so the data never leaves your machine. Run it from an empty folder outside the repo, for example `C:\restore-test`. Your app's local stack must be stopped first, because both use the same ports.

1. In R2, open the newest object and click **Download**.
2. Put the private key from the password manager into `key.txt` in that folder, then decrypt and unpack:

   ```powershell
   age -d -i key.txt -o backup.tar.gz (Get-ChildItem *.tar.gz.age | Select-Object -First 1)
   ```

   ```powershell
   tar -xzf backup.tar.gz; Remove-Item key.txt, backup.tar.gz, *.tar.gz.age
   ```

   Only `roles.sql`, `schema.sql` and `data.sql` are left. The key file is gone before anything else runs.

3. Start a blank stack. In the repo, run `pnpm exec supabase stop` first. Then, in `C:\restore-test`:

   ```powershell
   pnpm dlx supabase init
   ```

   ```powershell
   pnpm dlx supabase start -x studio,imgproxy,vector,logflare,storage-api,realtime,postgres-meta,supavisor,edge-runtime
   ```

4. Restore in one transaction. Use Supabase's documented order. Any error rolls everything back.

   ```powershell
   docker cp . supabase_db_restore-test:/tmp/restore
   ```

   ```powershell
   docker exec supabase_db_restore-test psql --single-transaction --variable ON_ERROR_STOP=1 --file /tmp/restore/roles.sql --file /tmp/restore/schema.sql --command "SET session_replication_role = replica" --file /tmp/restore/data.sql --dbname postgresql://postgres:postgres@localhost:5432/postgres
   ```

   The container name is `supabase_db_<project_id>`, and `project_id` is in `supabase/config.jsonc`. The check: the command ends without `ERROR`.

5. Compare a few counts against prod (Supabase → prod → SQL editor) and the scratch copy:

   ```sql
   select (select count(*) from auth.users) users, (select count(*) from public.transactions) transactions,
          (select count(*) from public.medications) medications, (select count(*) from public.trips) trips;
   ```

   ```powershell
   docker exec supabase_db_restore-test psql -U postgres -c "select (select count(*) from auth.users) users, (select count(*) from public.transactions) transactions, (select count(*) from public.medications) medications, (select count(*) from public.trips) trips;"
   ```

   Rows added after the backup ran explain small differences.

6. Clean up. Delete the decrypted data:

   ```powershell
   pnpm dlx supabase stop --no-backup
   ```

   ```powershell
   Remove-Item *.sql
   ```

## Disaster restore (prod is gone)

1. Create a new Supabase project. Restore with the step 6.4 command, running `psql` through Docker against the new project's **Session pooler** URI:

   ```powershell
   docker run --rm -v ${PWD}:/restore postgres:17 psql --single-transaction --variable ON_ERROR_STOP=1 --file /restore/roles.sql --file /restore/schema.sql --command "SET session_replication_role = replica" --file /restore/data.sql --dbname "<session pooler URI>"
   ```

2. These are not in the backup, so redo them by hand:
   - **Migration history.** Mark every migration applied, so the next deploy doesn't re-run them. Run this from the repo, linked to the new project:

     ```powershell
     pnpm exec supabase migration repair --status applied (Get-ChildItem supabase/migrations/*.sql | ForEach-Object { $_.Name.Split('_')[0] })
     ```

   - **Reminder schedule.** In the SQL editor, run `select cron.schedule('send-due-reminders', '* * * * *', 'select private.invoke_send_reminders()');`
   - **Vault secrets and the `reminders` secret key.** See `docs/runbooks/push.md` step 5. Vault data is encrypted with a key tied to the old project, so it can't be carried over.
   - **Edge Function secrets** (`VAPID_*`): see `docs/runbooks/push.md` step 2.
   - **Auth settings:** Google provider, redirect URLs, MFA. Follow `docs/setup.md`.
   - **The new project ref and keys:** Vercel env, the GitHub `prod` environment, and `SUPABASE_DB_URL` in `backup`.

## Rotation

- **R2 token leaked:** in R2, roll the token, then update the two `R2_*` secrets.
- **DB password changed:** update `SUPABASE_DB_URL`. Backups fail until you do.
- **age key leaked:** make a new key pair (step 1) and update `AGE_RECIPIENT`. Backups already in R2 stay readable with the old key, so delete them once a new backup has succeeded.
