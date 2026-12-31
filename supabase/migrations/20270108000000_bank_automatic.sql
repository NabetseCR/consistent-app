-- =============================================================================
-- Bank emails log themselves.
--
-- The owner's mail rule forwards each bank email to the app's mailbox, and the
-- bank-email Edge Function calls record_bank_email() with what it says. It
-- becomes a transaction at once. A store seen for the first time goes to an
-- "Unsorted" category; sorting it once teaches the store. Whatever would need
-- a guess (no exchange rate, text it could not read) waits in bank_inbox.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Unsorted: known by its key, so the owner may rename it
-- ---------------------------------------------------------------------------
alter table public.categories add column system_key text check (system_key = 'unsorted');
create unique index categories_system_key_idx on public.categories (book_id, system_key, kind) where system_key is not null;

create function private.unsorted_category(p_book uuid, p_kind text, p_owner uuid)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_bucket uuid;
begin
  update public.categories set archived_at = null
  where book_id = p_book and system_key = 'unsorted' and kind = p_kind
  returning id into v_id;
  if v_id is not null then return v_id; end if;

  insert into public.buckets (book_id, name, kind, target_pct, sort_order, created_by)
  values (p_book, 'Unsorted', 'other', 0, 999, p_owner)
  on conflict (book_id, name) do update set name = excluded.name
  returning id into v_bucket;
  insert into public.categories (book_id, bucket_id, name, kind, sort_order, system_key, created_by)
  values (p_book, v_bucket, case p_kind when 'income' then 'Unsorted income' else 'Unsorted' end, p_kind, 999, 'unsorted', p_owner)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.unsorted_category(uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.unsorted_category(uuid, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Received SINPE Móvil names no account, so one account is marked for it
-- ---------------------------------------------------------------------------
alter table public.account_cards drop constraint account_cards_last4_check,
  add constraint account_cards_last4_check check (last4 ~ '^[0-9]{4}$' or last4 = 'sinpe');
alter table public.bank_emails drop constraint bank_emails_card_last4_check,
  add constraint bank_emails_card_last4_check check (card_last4 ~ '^[0-9]{4}$' or card_last4 = 'sinpe'),
  -- Gmail asks the new mailbox to confirm the forwarding rule: the owner opens this.
  add column action_url text check (action_url ~ '^https://mail(-settings)?\.google\.com/' and length(action_url) <= 1000);

-- ---------------------------------------------------------------------------
-- 3. bank_inbox: Unsorted is not a choice to learn from
-- ---------------------------------------------------------------------------
create or replace view public.bank_inbox with (security_invoker = true) as
select
  e.id, e.book_id, e.received_at, e.sender, e.subject, e.status, e.kind,
  e.amount, e.currency, e.merchant, e.occurred_on, e.card_last4,
  a.id as account_id,
  c.id as category_id,
  m.id as match_id,
  e.action_url
from public.bank_emails e
left join public.account_cards k
  on k.book_id = e.book_id and k.last4 = e.card_last4 and k.currency = e.currency
left join public.accounts a on a.id = k.account_id and a.archived_at is null
left join lateral (
  select t.category_id
  from public.bank_emails p
  join public.transactions t on t.bank_email_id = p.id and t.book_id = p.book_id
  join public.categories tc on tc.id = t.category_id and tc.system_key is null
  where p.book_id = e.book_id and p.merchant_key = e.merchant_key
    and t.kind = case when e.kind = 'expense' then 'expense' else 'income' end
  order by t.updated_at desc, t.id
  limit 1
) last_choice on true
left join public.categories c
  on c.id = coalesce(last_choice.category_id, e.category_id) and c.book_id = e.book_id and c.archived_at is null
  and c.kind = case when e.kind = 'expense' then 'expense' else 'income' end
left join lateral (
  select t.id
  from public.transactions t
  where t.book_id = e.book_id and t.bank_email_id is null
    and t.amount = e.amount and t.currency = e.currency
    and t.occurred_on between e.occurred_on - 3 and e.occurred_on + 3
    and (t.kind in ('income', 'goal_withdrawal')) = (e.kind <> 'expense')
  order by abs(t.occurred_on - e.occurred_on), t.id
  limit 1
) m on true
where e.status <> 'ignored'
  and e.dismissed_at is null
  and not exists (select 1 from public.transactions t where t.bank_email_id = e.id and t.book_id = e.book_id);

-- ---------------------------------------------------------------------------
-- 4. bank_to_sort: logged, waiting only for a category
-- ---------------------------------------------------------------------------
create view public.bank_to_sort with (security_invoker = true) as
select t.id, t.book_id, t.kind, t.amount, t.currency, t.occurred_on, e.merchant, e.subject, t.category_id
from public.transactions t
join public.categories c on c.id = t.category_id and c.book_id = t.book_id and c.system_key = 'unsorted'
join public.bank_emails e on e.id = t.bank_email_id and e.book_id = t.book_id;
revoke all on public.bank_to_sort from public, anon, authenticated, service_role;
grant select on public.bank_to_sort to authenticated;

-- Sorts a transaction and every other unsorted one from the same store.
-- Returns how many. RLS decides which rows exist for the caller.
create function public.sort_bank_transaction(p_transaction uuid, p_category uuid)
returns int
language plpgsql security invoker set search_path = '' as $$
declare
  v_tx record;
  v_count int;
begin
  select t.id, t.book_id, t.kind, e.merchant_key into v_tx
  from public.transactions t
  left join public.bank_emails e on e.id = t.bank_email_id and e.book_id = t.book_id
  where t.id = p_transaction;
  if not found then return 0; end if;
  if not exists (select 1 from public.categories c where c.id = p_category and c.book_id = v_tx.book_id and c.kind = v_tx.kind) then
    raise exception 'pick a category of the same kind' using errcode = '23514';
  end if;

  update public.transactions t set category_id = p_category
  where t.id = v_tx.id
     or (t.book_id = v_tx.book_id and t.kind = v_tx.kind
         and t.category_id in (select c.id from public.categories c where c.book_id = v_tx.book_id and c.system_key = 'unsorted')
         and t.bank_email_id in (select e.id from public.bank_emails e
                                 where e.book_id = v_tx.book_id and e.merchant_key = v_tx.merchant_key));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.sort_bank_transaction(uuid, uuid) from public, anon;
grant execute on function public.sort_bank_transaction(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. record_bank_email: one email, once
-- ---------------------------------------------------------------------------
-- Definer only because auth.users is closed to the service role.
create function private.owner_by_email(p_email text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email)
$$;
revoke all on function private.owner_by_email(text) from public, anon, authenticated;
grant execute on function private.owner_by_email(text) to service_role;
grant execute on function private.closest_quote(uuid, char, date) to service_role;

-- result: logged     a transaction with a known category (or a recurring date)
--         unsorted   a transaction whose store has no category yet
--         linked     it was already logged by hand
--         waiting    left in bank_inbox for the owner
--         ignored    nothing moved (declined)
--         duplicate  this email was already recorded
-- p_auto is false when the email did not provably come from the owner's mailbox.
create function public.record_bank_email(
  p_owner_email text, p_message_id text, p_received_at timestamptz, p_sender text, p_subject text,
  p_status text, p_kind text, p_amount numeric, p_currency text, p_merchant text,
  p_occurred_on date, p_card_last4 text, p_action_url text, p_auto boolean)
returns table (result text, owner_id uuid)
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  v_owner uuid := private.owner_by_email(p_owner_email);
  v_book uuid;
  v_base text;
  v_email uuid;
  v_mail record;
  v_item record;
  v_kind text;
  v_quote numeric;
  v_category uuid;
  v_result text;
begin
  select b.id, b.base_currency into v_book, v_base
  from public.books b where b.owner_id = v_owner and b.kind = 'personal';
  if v_book is null then raise exception 'no book for this owner' using errcode = 'P0002'; end if;

  insert into public.bank_emails (book_id, message_id, received_at, sender, subject, status, kind, amount, currency,
                                  merchant, occurred_on, card_last4, action_url)
  values (v_book, p_message_id, p_received_at, p_sender, p_subject, p_status, p_kind, p_amount, p_currency,
          p_merchant, p_occurred_on, p_card_last4, p_action_url)
  on conflict (book_id, message_id) do nothing
  returning id into v_email;
  if v_email is null then return query select 'duplicate'::text, v_owner; return; end if;
  if p_status = 'ignored' then return query select 'ignored'::text, v_owner; return; end if;
  if p_status <> 'read' or not p_auto then return query select 'waiting'::text, v_owner; return; end if;

  select i.* into v_mail from public.bank_inbox i where i.id = v_email;
  v_kind := case when p_kind = 'expense' then 'expense' else 'income' end;
  v_quote := case when p_currency = v_base then 1 else private.closest_quote(v_book, p_currency, p_occurred_on) end;

  begin
    if v_mail.match_id is not null then
      update public.transactions set bank_email_id = v_email where id = v_mail.match_id;
      v_result := 'linked';
    elsif v_quote is null then
      v_result := 'waiting';
    else
      -- The same money as a recurring date nobody recorded yet: that is what it is.
      select i.id, i.account_id, i.category_id, i.debt_id, i.goal_id, d.due_on into v_item
      from public.recurring_items i
      cross join lateral public.recurrence_dates(i.freq, i.every, i.starts_on, i.ends_on, p_occurred_on - 3, p_occurred_on + 3) d(due_on)
      where i.book_id = v_book and not i.paused and p_kind in ('expense', 'income') and i.kind = p_kind
        and i.amount = p_amount and i.currency = p_currency
        and not exists (select 1 from public.transactions t where t.recurring_item_id = i.id and t.recurring_due_on = d.due_on)
        and not exists (select 1 from public.recurring_skips s where s.item_id = i.id and s.due_on = d.due_on)
      order by abs(d.due_on - p_occurred_on), i.id
      limit 1;
      if found then
        insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id,
                                         debt_id, goal_id, note, bank_email_id, recurring_item_id, recurring_due_on, created_by)
        values (v_book, v_kind, p_occurred_on, p_amount, p_currency, v_quote, v_item.category_id,
                coalesce(v_mail.account_id, v_item.account_id), v_item.debt_id, v_item.goal_id, p_merchant, v_email,
                v_item.id, v_item.due_on, v_owner);
        v_result := 'logged';
      else
        v_category := coalesce(v_mail.category_id, private.unsorted_category(v_book, v_kind, v_owner));
        insert into public.transactions (book_id, kind, occurred_on, amount, currency, fx_quote, category_id, account_id,
                                         note, bank_email_id, created_by)
        values (v_book, v_kind, p_occurred_on, p_amount, p_currency, v_quote, v_category, v_mail.account_id,
                p_merchant, v_email, v_owner);
        v_result := case when v_mail.category_id is null then 'unsorted' else 'logged' end;
      end if;
    end if;
  exception when integrity_constraint_violation then
    -- The ledger refused it: keep the email for the owner instead of losing it.
    v_result := 'waiting';
  end;
  return query select v_result, v_owner;
end;
$$;
revoke all on function public.record_bank_email(text, text, timestamptz, text, text, text, text, numeric, text, text, date, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.record_bank_email(text, text, timestamptz, text, text, text, text, numeric, text, text, date, text, text, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- 6. finance_reviews: the analysis the owner pastes back from Claude
-- ---------------------------------------------------------------------------
create table public.finance_reviews (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books (id) on delete cascade,
  content    jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 20000),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
select private.secure_book_table('public.finance_reviews');
