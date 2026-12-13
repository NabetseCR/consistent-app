-- FINANCES PR 9a: one entry does both.
--
-- An expense may carry a debt_id or a goal_id. It still counts as spending in
-- its category (budget_vs_actual sums expenses), and now it also pays the debt
-- down or funds the goal. So the car payment is logged once, as an expense in
-- Car linked to the loan, and Budget, the 50/30/20 check and Debts all agree.
--
-- The currency trigger (private.enforce_tx_currency) already checks any row
-- with a goal_id or debt_id, so a linked expense must be in the debt's or
-- goal's own currency.

-- 1. Links only where they make sense, and never to a goal and a debt at once.
--    Existing rows: only goal_* rows carry goal_id and only debt_payment rows
--    carry debt_id (enforced by the *_required checks plus app usage), so this
--    validates cleanly.
alter table public.transactions
  add constraint transactions_links_by_kind check (
    (goal_id is null or kind in ('expense', 'goal_contribution', 'goal_withdrawal'))
    and (debt_id is null or kind in ('expense', 'debt_payment'))
    and (goal_id is null or debt_id is null)
  );

-- 2. goal_progress: linked expenses count as contributions.
create or replace view public.goal_progress with (security_invoker = true) as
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
  select coalesce(sum(case t.kind when 'goal_withdrawal' then -t.amount else t.amount end), 0) as saved
  from public.transactions t
  where t.goal_id = g.id and t.book_id = g.book_id
    and t.kind in ('goal_contribution', 'goal_withdrawal', 'expense')
) s
cross join lateral (
  select ((extract(year from g.target_date) - extract(year from current_date)) * 12
          + extract(month from g.target_date) - extract(month from current_date))::int as months_left
) m;

-- 3. debt_balance: linked expenses count as payments.
create or replace view public.debt_balance with (security_invoker = true) as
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
  where t.debt_id = d.id and t.book_id = d.book_id and t.kind in ('debt_payment', 'expense')
) p;
