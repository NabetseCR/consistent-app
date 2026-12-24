-- B4: balances where they are seen every day.
--
-- balances_in_base(book): every active account's balance (account_balances) in
-- its own currency and in the book's base currency, with the total summed in
-- SQL. A balance is today's, so it converts at the latest rate on or before
-- today, or else the first rate after it (as expected_income does). An account
-- in a currency with no rate at all is left out of the total and counted in
-- unconverted. total and unconverted repeat on every row.
--
-- SECURITY INVOKER: the tables' RLS (aal2 + book access) decides what is seen.
create function public.balances_in_base(p_book uuid)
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
                   where r.book_id = p_book and r.currency = a.currency and r.valid_from <= current_date
                   order by r.valid_from desc limit 1),
                  (select r.quote from public.fx_rates r
                   where r.book_id = p_book and r.currency = a.currency and r.valid_from > current_date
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

revoke all on function public.balances_in_base(uuid) from public, anon;
grant execute on function public.balances_in_base(uuid) to authenticated;
