-- =============================================================================
-- B2, part 1: per-account balances, summed in SQL.
--
-- Each account has a balance on a date (opening_balance on opening_on), as the
-- bank shows it. account_balances adds every movement from that date on, in
-- the account's own currency:
--   income, goal withdrawal              +amount
--   expense, goal contribution,
--   debt payment, transfer out           -amount
--   transfer in                          +to_amount
-- A transfer records what left (amount, in the source account's currency) and
-- what arrived (to_amount, in the destination's), so it can cross currencies.
-- Movements before opening_on are already part of the opening balance.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. The balance on a date
-- ---------------------------------------------------------------------------
alter table public.accounts
  add column opening_balance numeric(14,2) not null default 0,
  add column opening_on date;
-- Existing accounts start at 0 from their first movement (or creation), so the
-- balance is the sum of everything logged until the owner enters the real one.
update public.accounts a set opening_on = least(a.created_at::date, (
  select min(t.occurred_on) from public.transactions t
  where t.book_id = a.book_id and (t.account_id = a.id or t.to_account_id = a.id)
));
alter table public.accounts
  alter column opening_on set not null,
  alter column opening_on set default current_date;

-- ---------------------------------------------------------------------------
-- 2. Transfers record the amount that arrived
-- ---------------------------------------------------------------------------
alter table public.transactions add column to_amount numeric(14,2) check (to_amount > 0);
update public.transactions set to_amount = amount where kind = 'transfer';
alter table public.transactions add constraint transactions_transfer_to_amount
  check ((kind = 'transfer') = (to_amount is not null));

-- ---------------------------------------------------------------------------
-- 3. A movement is in its account's currency
-- ---------------------------------------------------------------------------
-- The same trigger guards transactions and recurring_items: both have
-- account_id and currency. A cross-book id finds nothing and the composite FK
-- rejects it.
create or replace function private.enforce_tx_currency()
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

  if new.account_id is not null then
    select a.currency into expected from public.accounts a
    where a.id = new.account_id and a.book_id = new.book_id;
    if found and expected <> new.currency then
      raise exception 'transaction currency % must match the account currency %', new.currency, expected
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

-- An account's currency is fixed once money has moved through it.
create function private.guard_account_currency()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.currency <> old.currency and (
    exists (select 1 from public.transactions t
            where t.book_id = old.book_id and (t.account_id = old.id or t.to_account_id = old.id))
    or exists (select 1 from public.recurring_items i
               where i.book_id = old.book_id and (i.account_id = old.id or i.to_account_id = old.id))
  ) then
    raise exception 'account % already has movements in %', old.id, old.currency using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_account_currency() from public, anon, authenticated;
create trigger accounts_guard_currency
  before update of currency on public.accounts
  for each row execute function private.guard_account_currency();

create index transactions_account_id_idx on public.transactions (account_id) where account_id is not null;
create index transactions_to_account_id_idx on public.transactions (to_account_id) where to_account_id is not null;

-- ---------------------------------------------------------------------------
-- 4. account_balances: one row per account
-- ---------------------------------------------------------------------------
create view public.account_balances with (security_invoker = true) as
select
  a.book_id,
  a.id as account_id,
  a.currency,
  a.opening_balance,
  a.opening_on,
  a.opening_balance + coalesce(sum(
    case
      when t.to_account_id = a.id then t.to_amount
      when t.kind in ('income', 'goal_withdrawal') then t.amount
      else -t.amount
    end), 0) as balance
from public.accounts a
left join public.transactions t
  on t.book_id = a.book_id
 and (t.account_id = a.id or t.to_account_id = a.id)
 and t.occurred_on >= a.opening_on
group by a.book_id, a.id, a.currency, a.opening_balance, a.opening_on;

revoke all on public.account_balances from public, anon, authenticated;
grant select on public.account_balances to authenticated;
