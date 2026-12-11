# Runbook: who can sign up (email allowlist)

**Decision D1 (revised):** a `BEFORE INSERT` trigger on `auth.users` rejects any email that isn't in `private.allowed_emails`. Supabase's "Before User Created" hook would do the same job, but it's Team/Enterprise-only. The trigger works on every plan.

## Add a person (you on first setup, or family later)

Run this in the Supabase dashboard → *SQL Editor* of the **target project** (dev or prod):

```sql
insert into private.allowed_emails (email) values (lower('person@example.com'));
```

- Emails are stored lower-case. The table rejects mixed case, and the trigger compares case-insensitively.
- Then that person signs in with Google. The user and their profile are created, and TOTP enrollment is forced.

## Remove access

```sql
delete from private.allowed_emails where email = 'person@example.com';
```

This only blocks **new** sign-ups. To cut off an existing user, also delete or ban them in *Authentication → Users*. Deleting cascades to their data.

## Why the email is never in the repo

`supabase/seed.sql` only runs locally (`db reset`), and it allowlists fake `@test.local` users for tests. Real emails are personal data and stay out of git.

## What a rejected person sees

A generic Supabase error ("Database error saving new user"). That's the accepted tradeoff of the trigger approach.
