-- FINANCES PR 3a: the ledger (savings_goals, debts, budgets, budget_lines, transactions)
--
-- Same shape as the catalog (PR 2): book-secured, unique (id, book_id),
-- created_by for audit only. Every link to another finance table is a
-- COMPOSITE FK (x_id, book_id): FKs bypass RLS, so a plain FK would let a row
-- point at another book's data by id. Nullable links are fine: MATCH SIMPLE
-- skips the check when x_id is null.
--
-- Money numeric(14,2), rates numeric(18,6), currency char(3) on every amount.

-- ---------------------------------------------------------------------------
-- 1. savings_goals: progress is summed in the goal's own currency
-- ---------------------------------------------------------------------------
create table public.savings_goals (
  id            uuid primary key default gen_random_uuid(),
  book_id       uuid not null references public.books (id) on delete cascade,
  name          text not null check (length(name) between 1 and 80),
  target_amount numeric(14,2) not null check (target_amount > 0),
  target_date   date not null,
  currency      char(3) not null check (currency ~ '^[A-Z]{3}$'),
  account_id    uuid,
  archived_at   timestamptz,
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, name),
  foreign key (account_id, book_id) references public.accounts (id, book_id)
);

-- ---------------------------------------------------------------------------
-- 2. debts: the balance is summed in the debt's own currency
-- ---------------------------------------------------------------------------
create table public.debts (
  id                 uuid primary key default gen_random_uuid(),
  book_id            uuid not null references public.books (id) on delete cascade,
  name               text not null check (length(name) between 1 and 80),
  kind               text not null check (kind in ('loan', 'installment', 'card')),
  starting_balance   numeric(14,2) not null check (starting_balance > 0),
  currency           char(3) not null check (currency ~ '^[A-Z]{3}$'),
  starts_on          date not null,
  ends_on            date check (ends_on >= starts_on),
  installment_amount numeric(14,2) check (installment_amount > 0),
  account_id         uuid,
  archived_at        timestamptz,
  created_by         uuid not null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, name),
  foreign key (account_id, book_id) references public.accounts (id, book_id)
);

-- ---------------------------------------------------------------------------
-- 3. budgets (one per month) and budget_lines (planned per category)
-- ---------------------------------------------------------------------------
create table public.budgets (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books (id) on delete cascade,
  month      date not null check (extract(day from month) = 1),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, month)
);

-- planned_amount is in the BOOK's base currency, so there is no currency column.
create table public.budget_lines (
  id             uuid primary key default gen_random_uuid(),
  book_id        uuid not null references public.books (id) on delete cascade,
  budget_id      uuid not null,
  category_id    uuid not null,
  planned_amount numeric(14,2) not null check (planned_amount >= 0),
  created_by     uuid not null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, book_id),
  unique (budget_id, category_id),
  foreign key (budget_id, book_id) references public.budgets (id, book_id) on delete cascade,
  foreign key (category_id, book_id) references public.categories (id, book_id)
);
create index budget_lines_category_id_idx on public.budget_lines (category_id, book_id);

-- ---------------------------------------------------------------------------
-- 4. transactions: every money movement
-- ---------------------------------------------------------------------------
-- fx_rate_to_base is stored per row (prefilled from fx_rates by the client),
-- so editing fx_rates never rewrites history. amount_base is derived.
create table public.transactions (
  id              uuid primary key default gen_random_uuid(),
  book_id         uuid not null references public.books (id) on delete cascade,
  kind            text not null check (kind in
                    ('income', 'expense', 'goal_contribution', 'goal_withdrawal', 'debt_payment', 'transfer')),
  occurred_on     date not null,
  amount          numeric(14,2) not null check (amount > 0),
  currency        char(3) not null check (currency ~ '^[A-Z]{3}$'),
  fx_rate_to_base numeric(18,6) not null default 1 check (fx_rate_to_base > 0),
  amount_base     numeric(14,2) generated always as (round(amount * fx_rate_to_base, 2)) stored,
  category_id     uuid,
  account_id      uuid,
  to_account_id   uuid,
  goal_id         uuid,
  debt_id         uuid,
  note            text check (length(note) <= 500),
  trip_id         uuid, -- FK added in step 5 (Trips)
  created_by      uuid not null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, book_id),
  foreign key (category_id, book_id)   references public.categories (id, book_id),
  foreign key (account_id, book_id)    references public.accounts (id, book_id),
  foreign key (to_account_id, book_id) references public.accounts (id, book_id),
  foreign key (goal_id, book_id)       references public.savings_goals (id, book_id),
  foreign key (debt_id, book_id)       references public.debts (id, book_id),
  constraint transactions_category_required
    check (kind not in ('income', 'expense') or category_id is not null),
  constraint transactions_goal_required
    check (kind not in ('goal_contribution', 'goal_withdrawal') or goal_id is not null),
  constraint transactions_debt_required
    check (kind <> 'debt_payment' or debt_id is not null),
  constraint transactions_transfer_accounts
    check (kind <> 'transfer' or (account_id is not null and to_account_id is not null
                                  and account_id <> to_account_id))
);
create index transactions_book_occurred_on_idx on public.transactions (book_id, occurred_on);
create index transactions_category_id_idx on public.transactions (category_id) where category_id is not null;
create index transactions_goal_id_idx on public.transactions (goal_id) where goal_id is not null;
create index transactions_debt_id_idx on public.transactions (debt_id) where debt_id is not null;

-- Goal and debt progress are summed in their own currency, so a payment in
-- another currency would corrupt the balance. SECURITY INVOKER: it only reads
-- rows the caller can already see; a cross-book id finds nothing here and is
-- then rejected by the composite FK.
create function private.enforce_tx_currency()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  expected char(3);
begin
  if new.goal_id is not null then
    select g.currency into expected from public.savings_goals g
    where g.id = new.goal_id and g.book_id = new.book_id;
    if found and expected <> new.currency then
      raise exception 'transaction currency % must match the goal currency %', new.currency, expected
        using errcode = '23514';
    end if;
  end if;

  if new.debt_id is not null then
    select d.currency into expected from public.debts d
    where d.id = new.debt_id and d.book_id = new.book_id;
    if found and expected <> new.currency then
      raise exception 'transaction currency % must match the debt currency %', new.currency, expected
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function private.enforce_tx_currency() from public, anon, authenticated;

create trigger transactions_enforce_currency
  before insert or update on public.transactions
  for each row execute function private.enforce_tx_currency();

-- ---------------------------------------------------------------------------
-- 5. Secure and stamp every table
-- ---------------------------------------------------------------------------
select private.secure_book_table('public.savings_goals');
select private.secure_book_table('public.debts');
select private.secure_book_table('public.budgets');
select private.secure_book_table('public.budget_lines');
select private.secure_book_table('public.transactions');

create trigger savings_goals_set_updated_at before update on public.savings_goals
  for each row execute function private.set_updated_at();
create trigger debts_set_updated_at before update on public.debts
  for each row execute function private.set_updated_at();
create trigger budgets_set_updated_at before update on public.budgets
  for each row execute function private.set_updated_at();
create trigger budget_lines_set_updated_at before update on public.budget_lines
  for each row execute function private.set_updated_at();
create trigger transactions_set_updated_at before update on public.transactions
  for each row execute function private.set_updated_at();
