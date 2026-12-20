-- The budget template plans an expense category one of three ways:
--   share     plan_pct        a share of the month's expected income
--   fixed     plan_amount     an amount in the base currency (a loan, the rent)
--   recurring plan_recurring  the month's recurring expenses in the category
--
-- A fixed cost is not a share of income: as a share it would grow and shrink
-- with income. template_lines shows each category's amount next to its share
-- of expected income, so nothing is worked out by hand, and plan_from_template
-- fills the month from it. Every sum stays in SQL; both are SECURITY INVOKER,
-- so RLS (aal2 + book access) still decides what the caller sees and writes.

-- ---------------------------------------------------------------------------
-- 1. One way per category, expense categories only
-- ---------------------------------------------------------------------------
alter table public.categories
  add column plan_amount numeric(14,2) check (plan_amount >= 0),
  add column plan_recurring boolean not null default false,
  add constraint categories_plan_one_way
    check (num_nonnulls(plan_pct, plan_amount, nullif(plan_recurring, false)) <= 1),
  add constraint categories_plan_expense
    check (kind = 'expense' or (plan_amount is null and not plan_recurring));

-- Categories already paid by a recurring expense start out following it.
update public.categories c
set plan_recurring = true
where c.kind = 'expense' and c.archived_at is null and c.plan_pct is null
  and exists (select 1 from public.recurring_items i
              where i.book_id = c.book_id and i.category_id = c.id and i.kind = 'expense'
                and not i.paused and (i.ends_on is null or i.ends_on >= current_date));

-- ---------------------------------------------------------------------------
-- 2. template_lines(book, any day of the month)
-- ---------------------------------------------------------------------------
-- One row per active expense category. recurring is the month's recurring
-- expense dates not skipped, each at the closest rate (as expected_income);
-- unconverted counts dates in a currency with no rate at all. way is null for
-- a category outside the template, and then amount and pct are null too.
-- pct is null when nothing is expected. total and total_pct repeat on every
-- row: the whole template's amount and its share of expected income.
create function public.template_lines(p_book uuid, p_month date)
returns table (category_id uuid, way text, amount numeric(14,2), pct numeric(7,2),
               recurring numeric(14,2), unconverted integer, total numeric(14,2), total_pct numeric(7,2))
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', p_month)::date as m_from,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m_to
  ),
  e as (select expected from public.expected_income(p_book, p_month)),
  dates as (
    select i.category_id, i.amount,
           case when i.currency = bk.base_currency then 1
                else coalesce(
                  (select r.quote from public.fx_rates r
                   where r.book_id = p_book and r.currency = i.currency and r.valid_from <= s.due_on
                   order by r.valid_from desc limit 1),
                  (select r.quote from public.fx_rates r
                   where r.book_id = p_book and r.currency = i.currency and r.valid_from > s.due_on
                   order by r.valid_from limit 1))
           end as quote
    from bounds
    cross join lateral public.recurring_schedule(bounds.m_from, bounds.m_to) s
    join public.recurring_items i on i.id = s.item_id
    join public.books bk on bk.id = i.book_id
    where i.book_id = p_book and i.kind = 'expense' and s.status is distinct from 'skipped'
  ),
  rec as (
    select d.category_id,
           coalesce(sum(round(d.amount / d.quote, 2)) filter (where d.quote is not null), 0) as amount,
           count(*) filter (where d.quote is null)::integer as unconverted
    from dates d
    group by d.category_id
  ),
  lines as (
    select c.id, c.plan_pct,
           case when c.plan_pct is not null then 'share'
                when c.plan_amount is not null then 'fixed'
                when c.plan_recurring then 'recurring' end as way,
           case when c.plan_pct is not null then round(e.expected * c.plan_pct / 100, 2)
                when c.plan_amount is not null then c.plan_amount
                when c.plan_recurring then coalesce(rec.amount, 0) end as amount,
           coalesce(rec.amount, 0) as recurring,
           coalesce(rec.unconverted, 0) as unconverted,
           e.expected
    from public.categories c
    cross join e
    left join rec on rec.category_id = c.id
    where c.book_id = p_book and c.kind = 'expense' and c.archived_at is null
  )
  select l.id, l.way, l.amount::numeric(14,2),
         case when l.way = 'share' then l.plan_pct
              when l.amount is not null and l.expected > 0 then round(l.amount * 100 / l.expected, 2) end::numeric(7,2),
         l.recurring::numeric(14,2), l.unconverted,
         coalesce(sum(l.amount) over (), 0)::numeric(14,2),
         case when l.expected > 0 then round(coalesce(sum(l.amount) over (), 0) * 100 / l.expected, 2) end::numeric(7,2)
  from lines l
$$;

-- ---------------------------------------------------------------------------
-- 3. plan_from_template: every template category gets its amount
-- ---------------------------------------------------------------------------
-- Lines planned by hand for categories outside the template stay as they are.
create or replace function public.plan_from_template(p_book uuid, p_month date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_month  date := date_trunc('month', p_month)::date;
  v_budget uuid;
begin
  insert into public.budgets (book_id, month) values (p_book, v_month)
  on conflict (book_id, month) do update set updated_at = now()
  returning id into v_budget;

  insert into public.budget_lines (book_id, budget_id, category_id, planned_amount)
  select p_book, v_budget, l.category_id, l.amount
  from public.template_lines(p_book, v_month) l
  where l.way is not null
  on conflict (budget_id, category_id) do update set planned_amount = excluded.planned_amount;

  return v_budget;
end;
$$;

revoke all on function public.template_lines(uuid, date) from public, anon;
grant execute on function public.template_lines(uuid, date) to authenticated;
