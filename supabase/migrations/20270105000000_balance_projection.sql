-- FINANCES B4: where the balance is heading, for the Insights page.
--
-- balance_projection starts from today's total balance (balances_in_base) and
-- adds the recurring items still to come, one row per month from this one:
-- income comes in, every other kind goes out (expenses, debt payments, goal
-- contributions), and transfers are left out because the money stays in the
-- accounts. Only dates from today on that are neither confirmed nor skipped
-- count (recurring_schedule), so a confirmed date is already in the balance.
-- Items convert at today's closest rate; one with no rate at all is left out
-- and counted in `unconverted` with the accounts that have none. Every sum is
-- computed here. No row comes back for a book the caller cannot see.

create function public.balance_projection(p_book uuid, p_months integer default 6)
returns table (month date, income numeric(14,2), outflow numeric(14,2), net numeric(14,2),
               balance numeric(14,2), start_balance numeric(14,2), unconverted integer)
language plpgsql stable security invoker set search_path = '' as $$
declare
  m0 date := date_trunc('month', current_date)::date;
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
                else round(i.amount / private.closest_quote(p_book, i.currency, current_date), 2)
           end as amount_base
    from bk
    cross join public.recurring_schedule(current_date, (m0 + make_interval(months => p_months))::date - 1) s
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
revoke all on function public.balance_projection(uuid, integer) from public, anon;
grant execute on function public.balance_projection(uuid, integer) to authenticated;
