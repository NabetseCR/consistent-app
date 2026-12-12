-- FINANCES PR 3b: totals as security_invoker views
--
-- All sums happen in SQL, never in the client. security_invoker = true makes
-- every view run with the CALLER's rights, so the tables' RLS (aal2 + book
-- access) applies; the 001 catalog guard enforces it.
--
-- Base-currency totals use transactions.amount_base (each row's own stored
-- rate), so editing fx_rates never changes past totals. Goal and debt totals
-- use `amount` in the goal's or debt's own currency (enforced by
-- private.enforce_tx_currency).

-- ---------------------------------------------------------------------------
-- 1. budget_vs_actual: one row per (book, month, category)
-- ---------------------------------------------------------------------------
-- Full outer join: a category with spending but no budget line shows planned 0.
create view public.budget_vs_actual with (security_invoker = true) as
with planned as (
  select b.book_id, b.month, bl.category_id, sum(bl.planned_amount) as planned
  from public.budgets b
  join public.budget_lines bl on bl.budget_id = b.id and bl.book_id = b.book_id
  group by b.book_id, b.month, bl.category_id
),
spent as (
  select t.book_id, date_trunc('month', t.occurred_on)::date as month, t.category_id,
         sum(t.amount_base) as spent
  from public.transactions t
  where t.kind = 'expense'
  group by t.book_id, date_trunc('month', t.occurred_on)::date, t.category_id
)
select
  coalesce(p.book_id, s.book_id)         as book_id,
  coalesce(p.month, s.month)             as month,
  coalesce(p.category_id, s.category_id) as category_id,
  coalesce(p.planned, 0)                 as planned,
  coalesce(s.spent, 0)                   as spent,
  coalesce(p.planned, 0) - coalesce(s.spent, 0) as remaining
from planned p
full outer join spent s
  on s.book_id = p.book_id and s.month = p.month and s.category_id = p.category_id;

-- ---------------------------------------------------------------------------
-- 2. month_summary: one row per (book, month)
-- ---------------------------------------------------------------------------
create view public.month_summary with (security_invoker = true) as
with tx as (
  select t.book_id, date_trunc('month', t.occurred_on)::date as month,
         coalesce(sum(t.amount_base) filter (where t.kind = 'income'), 0)  as income,
         coalesce(sum(t.amount_base) filter (where t.kind = 'expense'), 0) as spent_total
  from public.transactions t
  group by t.book_id, date_trunc('month', t.occurred_on)::date
),
plan as (
  select b.book_id, b.month, coalesce(sum(bl.planned_amount), 0) as planned_total
  from public.budgets b
  left join public.budget_lines bl on bl.budget_id = b.id and bl.book_id = b.book_id
  group by b.book_id, b.month
)
select
  coalesce(tx.book_id, plan.book_id) as book_id,
  coalesce(tx.month, plan.month)     as month,
  coalesce(tx.income, 0)             as income,
  coalesce(plan.planned_total, 0)    as planned_total,
  coalesce(tx.spent_total, 0)        as spent_total,
  coalesce(tx.income, 0) - coalesce(plan.planned_total, 0) as unallocated
from tx
full outer join plan on plan.book_id = tx.book_id and plan.month = tx.month;

-- ---------------------------------------------------------------------------
-- 3. goal_progress: in the goal's own currency
-- ---------------------------------------------------------------------------
create view public.goal_progress with (security_invoker = true) as
select
  g.id as goal_id, g.book_id, g.name, g.currency, g.target_amount, g.target_date, g.archived_at,
  s.saved,
  round(s.saved / g.target_amount * 100, 2)  as pct,
  greatest(g.target_amount - s.saved, 0)     as remaining,
  case when s.saved >= g.target_amount then null
       else round((g.target_amount - s.saved) / greatest(m.months_left, 1), 2)
  end as monthly_needed
from public.savings_goals g
cross join lateral (
  select coalesce(sum(case t.kind when 'goal_contribution' then t.amount else -t.amount end), 0) as saved
  from public.transactions t
  where t.goal_id = g.id and t.book_id = g.book_id
    and t.kind in ('goal_contribution', 'goal_withdrawal')
) s
cross join lateral (
  select ((extract(year from g.target_date) - extract(year from current_date)) * 12
          + extract(month from g.target_date) - extract(month from current_date))::int as months_left
) m;

-- ---------------------------------------------------------------------------
-- 4. debt_balance: in the debt's own currency
-- ---------------------------------------------------------------------------
create view public.debt_balance with (security_invoker = true) as
select
  d.id as debt_id, d.book_id, d.name, d.kind, d.currency, d.starting_balance,
  d.installment_amount, d.starts_on, d.ends_on, d.archived_at,
  p.paid,
  greatest(d.starting_balance - p.paid, 0) as remaining,
  case when d.installment_amount is not null
       then ceil(greatest(d.starting_balance - p.paid, 0) / d.installment_amount)::int
  end as installments_left
from public.debts d
cross join lateral (
  select coalesce(sum(t.amount), 0) as paid
  from public.transactions t
  where t.debt_id = d.id and t.book_id = d.book_id and t.kind = 'debt_payment'
) p;

-- ---------------------------------------------------------------------------
-- 5. Grants: read-only, never anon (Supabase's default privileges grant all)
-- ---------------------------------------------------------------------------
revoke all on public.budget_vs_actual, public.month_summary, public.goal_progress, public.debt_balance
  from anon, authenticated, service_role;
grant select on public.budget_vs_actual, public.month_summary, public.goal_progress, public.debt_balance
  to authenticated, service_role;
