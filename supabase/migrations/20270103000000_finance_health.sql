-- FINANCES B4: health numbers for the Insights page, all in base currency and
-- all computed here, so the client never sums or divides money.
--
--   net worth      = active account balances - remaining active debts
--   savings rate   = (income - expenses - debt payments) / income
--
-- A debt payment is a debt_payment row or an expense linked to a debt (how
-- Transactions logs one). An expense linked to a goal is money put aside, so
-- it is kept, not spent.
--   debt load      = debt payments / income
--   emergency fund = liquid balances (checking, savings, cash) / average
--                    monthly spending (expenses + debt payments)
--
-- "6 months" is the six complete months before the current one, so a month
-- in progress doesn't drag the averages down. A debt in a currency with no
-- rate at all stays out of the total and is counted with the accounts that
-- have none (balances_in_base). Rates are null where there is nothing to
-- divide by. No row comes back for a book the caller cannot see.

-- The closest rate: the latest on or before the day, else the first after it.
create function private.closest_quote(p_book uuid, p_currency char(3), p_on date)
returns numeric
language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (select r.quote from public.fx_rates r
     where r.book_id = p_book and r.currency = p_currency and r.valid_from <= p_on
     order by r.valid_from desc limit 1),
    (select r.quote from public.fx_rates r
     where r.book_id = p_book and r.currency = p_currency and r.valid_from > p_on
     order by r.valid_from limit 1))
$$;
revoke all on function private.closest_quote(uuid, char, date) from public, anon;
grant execute on function private.closest_quote(uuid, char, date) to authenticated;

create function public.finance_health(p_book uuid)
returns table (
  base_currency      text,
  balances_total     numeric(14,2),
  debts_total        numeric(14,2),
  net_worth          numeric(14,2),
  unconverted        integer,
  income_month       numeric(14,2),
  kept_month         numeric(14,2),
  savings_rate_month numeric(7,2),
  debt_paid_month    numeric(14,2),
  debt_pct_month     numeric(7,2),
  income_6m          numeric(14,2),
  kept_6m            numeric(14,2),
  savings_rate_6m    numeric(7,2),
  debt_paid_6m       numeric(14,2),
  debt_pct_6m        numeric(7,2),
  liquid             numeric(14,2),
  monthly_spending   numeric(14,2),
  emergency_months   numeric(6,1)
)
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select date_trunc('month', current_date)::date as m0,
           (date_trunc('month', current_date) - interval '6 months')::date as m6
  ),
  accounts as (
    select b.kind, b.balance_base
    from public.balances_in_base(p_book) b
  ),
  debts as (
    select case when d.currency = bk.base_currency then d.remaining
                else round(d.remaining / private.closest_quote(p_book, d.currency, current_date), 2)
           end as remaining_base
    from public.debt_balance d
    join public.books bk on bk.id = d.book_id
    where d.book_id = p_book and d.archived_at is null and d.remaining > 0
  ),
  tx as (
    select t.occurred_on >= x.m0 as this_month, t.amount_base,
           case when t.kind = 'income' then 'income'
                when t.kind = 'debt_payment' or t.debt_id is not null then 'debt'
                when t.goal_id is not null then 'kept'
                else 'spent'
           end as flow
    from bounds x
    join public.transactions t
      on t.book_id = p_book and t.occurred_on >= x.m6
     and t.occurred_on < (x.m0 + interval '1 month')::date
     and t.kind in ('income', 'expense', 'debt_payment')
  ),
  flows as (
    select
      coalesce(sum(amount_base) filter (where flow = 'income' and this_month), 0) as income_month,
      coalesce(sum(amount_base) filter (where flow = 'spent' and this_month), 0) as spent_month,
      coalesce(sum(amount_base) filter (where flow = 'debt' and this_month), 0) as debt_month,
      coalesce(sum(amount_base) filter (where flow = 'income' and not this_month), 0) as income_6m,
      coalesce(sum(amount_base) filter (where flow = 'spent' and not this_month), 0) as spent_6m,
      coalesce(sum(amount_base) filter (where flow = 'debt' and not this_month), 0) as debt_6m
    from tx
  ),
  totals as (
    select
      (select coalesce(sum(a.balance_base), 0) from accounts a) as balances_total,
      (select coalesce(sum(d.remaining_base), 0) from debts d) as debts_total,
      (select count(*) filter (where a.balance_base is null) from accounts a)
        + (select count(*) filter (where d.remaining_base is null) from debts d) as unconverted,
      (select coalesce(sum(a.balance_base), 0) from accounts a where a.kind <> 'credit') as liquid
  ),
  derived as (
    select f.*, t.*,
           f.income_month - f.spent_month - f.debt_month as kept_month,
           f.income_6m - f.spent_6m - f.debt_6m as kept_6m,
           round((f.spent_6m + f.debt_6m) / 6, 2) as monthly_spending
    from flows f cross join totals t
  )
  select
    bk.base_currency,
    d.balances_total::numeric(14,2),
    d.debts_total::numeric(14,2),
    (d.balances_total - d.debts_total)::numeric(14,2),
    d.unconverted::integer,
    d.income_month::numeric(14,2),
    d.kept_month::numeric(14,2),
    round(d.kept_month / nullif(d.income_month, 0) * 100, 2)::numeric(7,2),
    d.debt_month::numeric(14,2),
    round(d.debt_month / nullif(d.income_month, 0) * 100, 2)::numeric(7,2),
    d.income_6m::numeric(14,2),
    d.kept_6m::numeric(14,2),
    round(d.kept_6m / nullif(d.income_6m, 0) * 100, 2)::numeric(7,2),
    d.debt_6m::numeric(14,2),
    round(d.debt_6m / nullif(d.income_6m, 0) * 100, 2)::numeric(7,2),
    d.liquid::numeric(14,2),
    d.monthly_spending::numeric(14,2),
    round(d.liquid / nullif(d.monthly_spending, 0), 1)::numeric(6,1)
  from public.books bk
  cross join derived d
  where bk.id = p_book
$$;
revoke all on function public.finance_health(uuid) from public, anon;
grant execute on function public.finance_health(uuid) to authenticated;
