# Runbook: locked out of MFA (lost authenticator)

**Decision D4:** TOTP is mandatory and Supabase has no backup codes. Prevention comes first.

## Prevention (do this once, right after first sign-in)

1. Sign in, then enroll the first authenticator (phone app) when the app asks.
2. In the app, open **Security → Add backup authenticator**, then add it to your password manager (1Password, Bitwarden, etc.). Use the manual key shown under the QR code.
3. Check: sign out, sign in, and enter a code from the **backup** authenticator. It must work.

With two factors, losing one device is a non-event.

## Recovery (both authenticators lost)

This uses the project's **secret key**. That key bypasses RLS and can read every row. Run it only from your own trusted machine, and never paste it into a browser, chat, or file in the repo.

1. In the Supabase dashboard → *Authentication → Users*, confirm your user id. Use the **prod** project only if prod is the locked one.
2. From a terminal (the key lives only in this shell's memory):

   ```powershell
   $env:SB_URL = "https://<project-ref>.supabase.co"
   $env:SB_SECRET = Read-Host -AsSecureString "Secret key" | ConvertFrom-SecureString -AsPlainText
   $user = "<your-user-id>"
   $h = @{ apikey = $env:SB_SECRET; Authorization = "Bearer $env:SB_SECRET" }
   $factors = Invoke-RestMethod -Headers $h "$env:SB_URL/auth/v1/admin/users/$user/factors"
   $factors | ForEach-Object { Invoke-RestMethod -Method Delete -Headers $h "$env:SB_URL/auth/v1/admin/users/$user/factors/$($_.id)" }
   Remove-Item Env:SB_SECRET
   ```

3. Sign in with Google. The app will force a new TOTP enrollment.
4. Immediately redo **Prevention** step 2 (backup authenticator).
5. Rotate the secret key in the dashboard (*Settings → API Keys*) if there's any chance it was exposed.

## Why not backup codes?

Supabase doesn't provide them. Building them ourselves means hand-rolled auth code (hashing, rate limiting, single use) on the most sensitive path. Two TOTP factors plus this runbook gives the same resilience without new attack surface.
