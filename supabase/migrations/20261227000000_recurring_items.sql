-- =============================================================================
-- Recurring items: salary, rent, subscriptions, loan payments, savings.
--
-- The app SUGGESTS each due date and the owner CONFIRMS it; nothing is posted
-- on its own. A confirmed date is the transaction that carries the link
-- (recurring_item_id + recurring_due_on), so confirming is one atomic insert
-- and deleting that transaction makes the date due again. Skipped dates live
-- in recurring_skips. Due dates are computed here, never stored.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. The rule: which dates an item falls on
-- ---------------------------------------------------------------------------
-- "every N days/weeks/months/years from starts_on", or the quincena (the 15th
-- and the last day of each month). Months and years keep the start day and
-- fall on the last day of shorter months (Jan 31 -> Feb 28 -> Mar 31), so they
-- never drift. Pure date math, so it lives in public (it reads no data).
create function public.recurrence_dates(
  p_freq text, p_every int, p_starts date, p_ends date, p_from date, p_to date)
returns setof date
language sql
immutable
set search_path = ''
as $$
  with steps as (
    -- Bounds on the number of steps: a step is never shorter than min_days nor
    -- longer than max_days (n months span 28n to 31n days, n years 365n to
    -- 366n), so the series covers the window without scanning from an old start.
    select case p_freq when 'days' then p_every when 'weeks' then 7 * p_every
                       when 'months' then 28 * p_every else 365 * p_every end as min_days,
           case p_freq when 'days' then p_every when 'weeks' then 7 * p_every
                       when 'months' then 31 * p_every else 366 * p_every end as max_days,
           case p_freq when 'years' then 12 * p_every else p_every end as months
  ),
  candidates as (
    select case p_freq
             when 'days' then p_starts + k * p_every
             when 'weeks' then p_starts + k * 7 * p_every
             -- The start day in the target month, or its last day if shorter.
             else (date_trunc('month', p_starts::timestamp) + make_interval(months => k * s.months))::date
                  + least(extract(day from p_starts)::int,
                          extract(day from date_trunc('month', p_starts::timestamp)
                                           + make_interval(months => k * s.months + 1) - interval '1 day')::int) - 1
           end as d
    from steps s
    cross join generate_series(greatest(0, (p_from - p_starts) / s.max_days),
                               greatest(0, (p_to - p_starts) / s.min_days)) k
    where p_freq in ('days', 'weeks', 'months', 'years')
    union all
    select v.d
    from generate_series(greatest(date_trunc('month', p_starts::timestamp), date_trunc('month', p_from::timestamp)),
                         p_to::timestamp, interval '1 month') m
    cross join lateral (values ((m + interval '14 days')::date),
                               ((m + interval '1 month' - interval '1 day')::date)) v(d)
    where p_freq = 'semimonthly'
  )
  select d from candidates
  where d >= p_starts and d >= p_from and d <= p_to and (p_ends is null or d <= p_ends)
  order by d
$$;
revoke all on function public.recurrence_dates(text, int, date, date, date, date) from public, anon;
grant execute on function public.recurrence_dates(text, int, date, date, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. recurring_items: what repeats, checked like the transaction it becomes
-- ---------------------------------------------------------------------------
create table public.recurring_items (
  id            uuid primary key default gen_random_uuid(),
  book_id       uuid not null references public.books (id) on delete cascade,
  name          text not null check (length(name) between 1 and 80),
  kind          text not null check (kind in
                  ('income', 'expense', 'goal_contribution', 'debt_payment', 'transfer')),
  amount        numeric(14,2) not null check (amount > 0), -- expected; editable when confirming
  currency      char(3) not null check (currency ~ '^[A-Z]{3}$'),
  account_id    uuid not null, -- so per-account balances can follow it
  to_account_id uuid,
  category_id   uuid,
  goal_id       uuid,
  debt_id       uuid,
  freq          text not null check (freq in ('days', 'weeks', 'months', 'years', 'semimonthly')),
  every         int not null default 1 check (every between 1 and 366),
  starts_on     date not null,
  ends_on       date,
  paused        boolean not null default false,
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, book_id),
  foreign key (account_id, book_id)    references public.accounts (id, book_id),
  foreign key (to_account_id, book_id) references public.accounts (id, book_id),
  foreign key (category_id, book_id)   references public.categories (id, book_id),
  foreign key (goal_id, book_id)       references public.savings_goals (id, book_id),
  foreign key (debt_id, book_id)       references public.debts (id, book_id),
  constraint recurring_items_semimonthly_every check (freq <> 'semimonthly' or every = 1),
  constraint recurring_items_ends_after_start check (ends_on is null or ends_on >= starts_on),
  -- The same rules as public.transactions, so a confirmed date always inserts.
  constraint recurring_items_category_required
    check (kind not in ('income', 'expense') or category_id is not null),
  constraint recurring_items_goal_required check (kind <> 'goal_contribution' or goal_id is not null),
  constraint recurring_items_debt_required check (kind <> 'debt_payment' or debt_id is not null),
  constraint recurring_items_transfer_accounts
    check (case when kind = 'transfer' then to_account_id is not null and to_account_id <> account_id
                else to_account_id is null end),
  constraint recurring_items_links_by_kind check (
    (goal_id is null or kind in ('expense', 'goal_contribution'))
    and (debt_id is null or kind in ('expense', 'debt_payment'))
    and (goal_id is null or debt_id is null)
  )
);

-- Goals and debts are tracked in their own currency (same trigger as transactions).
create trigger recurring_items_enforce_currency
  before insert or update on public.recurring_items
  for each row execute function private.enforce_tx_currency();

select private.secure_book_table('public.recurring_items');
create trigger recurring_items_set_updated_at before update on public.recurring_items
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Confirmed dates: the transaction carries the link
-- ---------------------------------------------------------------------------
alter table public.transactions
  add column recurring_item_id uuid,
  add column recurring_due_on  date,
  -- Deleting an item keeps the money that really moved; only the link goes.
  add constraint transactions_recurring_fk foreign key (recurring_item_id, book_id)
    references public.recurring_items (id, book_id) on delete set null (recurring_item_id),
  add constraint transactions_recurring_due_on check (recurring_item_id is null or recurring_due_on is not null);
create unique index transactions_recurring_date_idx on public.transactions (recurring_item_id, recurring_due_on)
  where recurring_item_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Skipped dates
-- ---------------------------------------------------------------------------
create table public.recurring_skips (
  book_id    uuid not null references public.books (id) on delete cascade,
  item_id    uuid not null,
  due_on     date not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (item_id, due_on),
  foreign key (item_id, book_id) references public.recurring_items (id, book_id) on delete cascade
);
select private.secure_book_table('public.recurring_skips');

-- ---------------------------------------------------------------------------
-- 5. The schedule: every date in a window, with what became of it
-- ---------------------------------------------------------------------------
-- status: null (due or upcoming), 'confirmed' (transaction_id says which) or
-- 'skipped'. Invoker: RLS shows each owner only their own items. Paused items
-- suggest nothing. The window is capped so a call stays cheap.
create function public.recurring_schedule(p_from date, p_to date)
returns table (item_id uuid, due_on date, status text, transaction_id uuid)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    raise exception 'recurring_schedule: the window must be 0 to 731 days' using errcode = '22023';
  end if;

  return query
  select i.id, d.d,
         case when t.id is not null then 'confirmed' when s.item_id is not null then 'skipped' end,
         t.id
  from public.recurring_items i
  cross join lateral public.recurrence_dates(i.freq, i.every, i.starts_on, i.ends_on, p_from, p_to) as d(d)
  left join public.transactions t on t.recurring_item_id = i.id and t.recurring_due_on = d.d
  left join public.recurring_skips s on s.item_id = i.id and s.due_on = d.d
  where not i.paused
  order by d.d, i.name;
end;
$$;
revoke all on function public.recurring_schedule(date, date) from public, anon;
grant execute on function public.recurring_schedule(date, date) to authenticated;
