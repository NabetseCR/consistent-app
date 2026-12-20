-- expected_income: income still to come converts at the closest rate.
--
-- A rate is usually added on the day it is looked up, so earlier dates in the
-- month had none on or before them and were left out as unconverted. Upcoming
-- income is an estimate, so it now uses the latest rate on or before its date,
-- or else the first rate after it. Only a currency with no rate at all stays
-- unconverted. Recorded income is unchanged: it keeps the rate it was logged at.
create or replace function public.expected_income(p_book uuid, p_month date)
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
