-- B3: the budget from expected income, with the distribution as a template.
--
-- expected income of a month = income recorded in it
--                            + recurring income dates in it not yet recorded or skipped,
-- all in the book's base currency (each date at its rate, as a transaction would be).
-- Each expense category may keep plan_pct, its share of income; a month's plan
-- is then expected income x share per category. Every sum stays in SQL.
--
-- All three functions are SECURITY INVOKER, so the tables' RLS (aal2 + book
-- access) still decides what the caller sees and may write.

-- ---------------------------------------------------------------------------
-- 1. The template: a share of income per expense category (null: not in it)
-- ---------------------------------------------------------------------------
alter table public.categories
  add column plan_pct numeric(5,2) check (plan_pct between 0 and 100),
  add constraint categories_plan_pct_expense check (plan_pct is null or kind = 'expense');

-- ---------------------------------------------------------------------------
-- 2. expected_income(book, any day of the month)
-- ---------------------------------------------------------------------------
-- unconverted counts upcoming dates in a currency with no rate on that date:
-- they are left out of the total rather than guessed.
create function public.expected_income(p_book uuid, p_month date)
returns table (recorded numeric(14,2), upcoming numeric(14,2), expected numeric(14,2), unconverted integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', p_month)::date as m_from,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m_to
  ),
  rec as (
    select coalesce(sum(t.amount_base), 0) as amount
    from public.transactions t, bounds
    where t.book_id = p_book and t.kind = 'income' and t.occurred_on between bounds.m_from and bounds.m_to
  ),
  dates as (
    select i.amount,
           case when i.currency = bk.base_currency then 1
                else (select r.quote from public.fx_rates r
                      where r.book_id = p_book and r.currency = i.currency and r.valid_from <= s.due_on
                      order by r.valid_from desc limit 1)
           end as quote
    from bounds
    cross join lateral public.recurring_schedule(bounds.m_from, bounds.m_to) s
    join public.recurring_items i on i.id = s.item_id
    join public.books bk on bk.id = i.book_id
    where i.book_id = p_book and i.kind = 'income' and s.status is null
  ),
  up as (
    select coalesce(sum(round(d.amount / d.quote, 2)) filter (where d.quote is not null), 0) as amount,
           count(*) filter (where d.quote is null)::integer as unconverted
    from dates d
  )
  select rec.amount::numeric(14,2), up.amount::numeric(14,2), (rec.amount + up.amount)::numeric(14,2), up.unconverted
  from rec, up
$$;

-- ---------------------------------------------------------------------------
-- 3. plan_from_template(book, any day of the month)
-- ---------------------------------------------------------------------------
-- Creates the month's budget if needed and sets every active template
-- category's line to expected x share. Lines planned by hand for categories
-- outside the template stay as they are.
create function public.plan_from_template(p_book uuid, p_month date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_month  date := date_trunc('month', p_month)::date;
  v_budget uuid;
  v_income numeric;
begin
  insert into public.budgets (book_id, month) values (p_book, v_month)
  on conflict (book_id, month) do update set updated_at = now()
  returning id into v_budget;

  select e.expected into v_income from public.expected_income(p_book, v_month) e;

  insert into public.budget_lines (book_id, budget_id, category_id, planned_amount)
  select p_book, v_budget, c.id, round(v_income * c.plan_pct / 100, 2)
  from public.categories c
  where c.book_id = p_book and c.kind = 'expense' and c.archived_at is null and c.plan_pct is not null
  on conflict (budget_id, category_id) do update set planned_amount = excluded.planned_amount;

  return v_budget;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. budget_shares(book, any day of the month): buckets against expected income
-- ---------------------------------------------------------------------------
-- Planned and spent per bucket come from budget_vs_actual; with nothing
-- expected the shares are null rather than a division by zero.
create function public.budget_shares(p_book uuid, p_month date)
returns table (bucket_id uuid, target_pct numeric(5,2), planned_pct numeric, spent_pct numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with e as (select expected from public.expected_income(p_book, p_month)),
  per_bucket as (
    select c.bucket_id, sum(bva.planned) as planned, sum(bva.spent) as spent
    from public.budget_vs_actual bva
    join public.categories c on c.id = bva.category_id and c.book_id = bva.book_id
    where bva.book_id = p_book and bva.month = date_trunc('month', p_month)::date
    group by c.bucket_id
  )
  select bk.id, bk.target_pct,
         case when e.expected > 0 then round(coalesce(pb.planned, 0) * 100 / e.expected, 1) end,
         case when e.expected > 0 then round(coalesce(pb.spent, 0) * 100 / e.expected, 1) end
  from public.buckets bk
  cross join e
  left join per_bucket pb on pb.bucket_id = bk.id
  where bk.book_id = p_book
  order by bk.sort_order, bk.name
$$;

revoke all on function public.expected_income(uuid, date), public.plan_from_template(uuid, date),
  public.budget_shares(uuid, date) from public, anon;
grant execute on function public.expected_income(uuid, date), public.plan_from_template(uuid, date),
  public.budget_shares(uuid, date) to authenticated;
