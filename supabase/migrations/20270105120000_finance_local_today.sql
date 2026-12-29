-- FINANCES: "today" is the owner's local date.
--
-- current_date is the server's date, UTC. After 18:00 in Costa Rica that is
-- already tomorrow, so a new account opened "tomorrow" and left out that day's
-- movements, a recurring item due that day dropped out of the projection, and
-- on the last evening of a month Insights had already moved to the next one.
--
-- private.today() is the rule Health, Gospel and Trips already follow: the date
-- in the caller's profiles.timezone (UTC without one). The definitions below
-- are unchanged except for that. Accounts already created keep their date: the
-- owner sets it in Setup, and only the owner knows the right one.

create function private.today()
returns date
language sql stable security invoker set search_path = '' as $$
  select (now() at time zone coalesce(
    (select p.timezone from public.profiles p where p.owner_id = (select auth.uid())), 'UTC'))::date
$$;
revoke all on function private.today() from public, anon;
grant execute on function private.today() to authenticated, service_role;

alter table public.accounts alter column opening_on set default private.today();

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
  select ((extract(year from g.target_date) - extract(year from (select private.today()))) * 12
          + extract(month from g.target_date) - extract(month from (select private.today())))::int as months_left
) m;

create or replace function public.balances_in_base(p_book uuid)
returns table (account_id uuid, name text, currency char(3), kind text, balance numeric(14,2),
               balance_base numeric(14,2), total numeric(14,2), unconverted integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with rows as (
    select a.id, a.name, a.currency, a.kind, a.created_at, ab.balance,
           case when a.currency = bk.base_currency then ab.balance
                else round(ab.balance / coalesce(
                  (select r.quote from public.fx_rates r
                   where r.book_id = p_book and r.currency = a.currency and r.valid_from <= (select private.today())
                   order by r.valid_from desc limit 1),
                  (select r.quote from public.fx_rates r
                   where r.book_id = p_book and r.currency = a.currency and r.valid_from > (select private.today())
                   order by r.valid_from limit 1)), 2)
           end as balance_base
    from public.accounts a
    join public.account_balances ab on ab.account_id = a.id and ab.book_id = a.book_id
    join public.books bk on bk.id = a.book_id
    where a.book_id = p_book and a.archived_at is null
  )
  select r.id, r.name, r.currency, r.kind, r.balance::numeric(14,2), r.balance_base::numeric(14,2),
         coalesce(sum(r.balance_base) over (), 0)::numeric(14,2),
         (count(*) filter (where r.balance_base is null) over ())::integer
  from rows r
  order by r.created_at
$$;

create or replace function public.finance_health(p_book uuid)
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
    select date_trunc('month', (select private.today()))::date as m0,
           (date_trunc('month', (select private.today())) - interval '6 months')::date as m6
  ),
  accounts as (
    select b.kind, b.balance_base
    from public.balances_in_base(p_book) b
  ),
  debts as (
    select case when d.currency = bk.base_currency then d.remaining
                else round(d.remaining / private.closest_quote(p_book, d.currency, (select private.today())), 2)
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

create or replace function public.bucket_distribution(p_book uuid)
returns table (bucket_id uuid, name text, kind text, target_pct numeric(5,2),
               spent numeric(14,2), spent_pct numeric(5,1), income numeric(14,2))
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select date_trunc('month', (select private.today()))::date as m0,
           (date_trunc('month', (select private.today())) - interval '6 months')::date as m6
  ),
  tx as (
    select t.kind, t.amount_base, c.bucket_id
    from bounds x
    join public.transactions t
      on t.book_id = p_book and t.occurred_on >= x.m6 and t.occurred_on < x.m0
     and t.kind in ('income', 'expense')
    left join public.categories c on c.id = t.category_id and c.book_id = t.book_id
  ),
  inc as (select coalesce(sum(amount_base) filter (where kind = 'income'), 0) as income from tx)
  select bk.id, bk.name, bk.kind, bk.target_pct,
         s.spent::numeric(14,2),
         round(s.spent * 100 / nullif(inc.income, 0), 1)::numeric(5,1),
         inc.income::numeric(14,2)
  from public.buckets bk
  cross join inc
  cross join lateral (
    select coalesce(sum(tx.amount_base), 0) as spent
    from tx where tx.kind = 'expense' and tx.bucket_id = bk.id
  ) s
  where bk.book_id = p_book
  order by bk.sort_order, bk.name
$$;

create or replace function public.top_categories(p_book uuid, p_limit integer default 5)
returns table (category_id uuid, name text, bucket text, spent numeric(14,2),
               share_pct numeric(5,1), total_spent numeric(14,2), rank integer)
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select date_trunc('month', (select private.today()))::date as m0,
           (date_trunc('month', (select private.today())) - interval '6 months')::date as m6
  ),
  per_category as (
    select c.id, c.name, bk.name as bucket, sum(t.amount_base) as spent
    from bounds x
    join public.transactions t
      on t.book_id = p_book and t.occurred_on >= x.m6 and t.occurred_on < x.m0 and t.kind = 'expense'
    join public.categories c on c.id = t.category_id and c.book_id = t.book_id
    join public.buckets bk on bk.id = c.bucket_id and bk.book_id = c.book_id
    group by c.id, c.name, bk.name
  ),
  ranked as (
    select p.*, sum(p.spent) over () as total_spent,
           row_number() over (order by p.spent desc, p.name) as rank
    from per_category p
  )
  select r.id, r.name, r.bucket, r.spent::numeric(14,2),
         round(r.spent * 100 / r.total_spent, 1)::numeric(5,1),
         r.total_spent::numeric(14,2), r.rank::integer
  from ranked r
  where r.rank <= p_limit
  order by r.rank
$$;

create or replace function public.balance_projection(p_book uuid, p_months integer default 6)
returns table (month date, income numeric(14,2), outflow numeric(14,2), net numeric(14,2),
               balance numeric(14,2), start_balance numeric(14,2), unconverted integer)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_today date := private.today();
  m0 date := date_trunc('month', v_today)::date;
begin
  if p_months is null or p_months not between 1 and 12 then
    raise exception 'balance_projection: months must be 1 to 12' using errcode = '22023';
  end if;

  return query
  with bk as (
    select b.id, b.base_currency from public.books b where b.id = p_book
  ),
  start as (
    select coalesce(max(x.total), 0) as total,
           coalesce(max(x.unconverted), 0) as unconverted
    from public.balances_in_base(p_book) x
  ),
  months as (
    select (m0 + make_interval(months => k))::date as month
    from generate_series(0, p_months - 1) k
  ),
  due as (
    select date_trunc('month', s.due_on)::date as month, i.id as item_id, i.kind,
           case when i.currency = bk.base_currency then i.amount
                else round(i.amount / private.closest_quote(p_book, i.currency, v_today), 2)
           end as amount_base
    from bk
    cross join public.recurring_schedule(v_today, (m0 + make_interval(months => p_months))::date - 1) s
    join public.recurring_items i on i.id = s.item_id and i.book_id = bk.id
    where s.status is null and i.kind <> 'transfer'
  ),
  per_month as (
    select m.month,
           coalesce(sum(d.amount_base) filter (where d.kind = 'income'), 0) as income,
           coalesce(sum(d.amount_base) filter (where d.kind <> 'income'), 0) as outflow
    from months m
    left join due d on d.month = m.month
    group by m.month
  ),
  missing as (
    select count(distinct d.item_id) as items from due d where d.amount_base is null
  )
  select p.month,
         p.income::numeric(14,2),
         p.outflow::numeric(14,2),
         (p.income - p.outflow)::numeric(14,2),
         (st.total + sum(p.income - p.outflow) over (order by p.month))::numeric(14,2),
         st.total::numeric(14,2),
         (st.unconverted + mi.items)::integer
  from bk
  cross join start st
  cross join missing mi
  cross join per_month p
  order by p.month;
end;
$$;
