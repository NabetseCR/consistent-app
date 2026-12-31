# Bank emails: one-time setup

A bank email becomes a transaction by itself:

**Bank → your Gmail → Gmail filter → the app's mailbox (CloudMailin) → `bank-email` function → transaction → notification**

Do these steps in order, after the migration and functions are deployed. Keep every secret in the password manager: never in chat, issues or commits.

## 1. Create the mailbox secret

In the password manager, generate a password of 40 or more letters and numbers (no symbols). Name it `BANK_INBOX_SECRET`.

## 2. Give it to the function

Supabase dashboard → the **prod** project → **Edge Functions → Secrets**. Add:

| Name | Value |
|---|---|
| `BANK_INBOX_SECRET` | the password from step 1 |
| `BANK_INBOX_EMAIL` | the Gmail address you sign in to the app with |

They apply immediately. Until both exist, the function refuses everything.

## 3. Create the mailbox

1. Sign up at [cloudmailin.com](https://www.cloudmailin.com) (free plan) and create an address.
2. **Target URL:** `https://<project-ref>.supabase.co/functions/v1/bank-email`
3. **Format:** JSON (Normalized).
4. In the address's authorization settings, set the **Authorization header** to `Bearer `, a space, then the password from step 1.
5. Copy the address it gives you (it ends in `cloudmailin.net`). Keep it private.

## 4. Tell the app which account is which

App → Finances → Setup → Accounts → **Bank emails** on each account: the last 4 digits of its cards **and** of the account number. Tick *Received SINPE Móvil arrives here* on one account per currency.

Also check there is an exchange rate for each currency you spend in: without one, the email waits.

## 5. Forward the bank's emails

Do this on a computer; the Gmail app cannot.

1. Gmail → ⚙ → **See all settings → Forwarding and POP/IMAP → Add a forwarding address** → paste the mailbox address.
2. Gmail sends a confirmation to the mailbox. In the app, Finances → Transactions → *From your bank* → **Confirm forwarding**, confirm on Google's page, then dismiss it.
3. Leave **Disable forwarding** selected: only the filter should forward, never all your mail.
4. Gmail → search box → filter icon → **From**:

   ```
   NotificacionBAC@baccredomatic.cr OR notificaciones@baccredomatic.cr OR NotificacionesGMSoft@grupomutual.fi.cr
   ```

   → **Create filter** → tick **Forward it to** and choose the mailbox → **Create filter**.

Use exactly those addresses. The banks' `.com` senders send one-time codes and statements, which must never leave your mailbox.

## 6. Check it

Buy something small. Within a few minutes you get *New transaction logged*. If not:

| Where to look | What it tells you |
|---|---|
| App → Transactions → *From your bank* | It arrived but waits for you |
| CloudMailin → the address → message history | `401`: the header and `BANK_INBOX_SECRET` differ. `500`: check `BANK_INBOX_EMAIL`; it will be retried |
| Gmail → the bank's email | It was not from one of the three senders |

## What it does with each email

- **Known store:** logged with the category you used last time.
- **New store:** logged as *Unsorted*. Choose a category once and the store is remembered.
- **Same amount as a recurring item within 3 days:** recorded as that item.
- **Same amount as one you typed within 3 days:** linked to it, not logged twice.
- **No exchange rate, a new layout, or not forwarded by your Gmail:** waits for you. Nothing is guessed.
- **Any other sender:** ignored, nothing stored.

A purchase in a currency that no account with those digits uses is logged without an account. Moving money between your own accounts arrives as an expense and an income: delete them and add a transfer.

## Changing the secret

Generate a new one, then update it in Supabase and in CloudMailin. Emails that arrive in between bounce, so do both one after the other.
