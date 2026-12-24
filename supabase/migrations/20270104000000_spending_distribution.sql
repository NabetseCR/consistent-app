-- FINANCES B4: where the money went, for the Insights page. Both functions
-- look at the six complete months before the current one (like
-- finance_health), in base currency, with every sum and share computed here.
--
--   bucket_distribution: each bucket's spending as a share of income, next to
--     its target (the 50/30/20 check over half a year). Spending is every
--     expense through its category's bucket, as in bucket_vs_target. Shares
--     are null with no income.
--   top_categories: the categories that took the most, as a share of all
--     spending, best first. Categories with nothing spent are left out.
--
-- No row comes back for a book the caller cannot see.

create function public.bucket_distribution(p_book uuid)
returns table (bucket_id uuid, name text, kind text, target_pct numeric(5,2),
               spent numeric(14,2), spent_pct numeric(5,1), income numeric(14,2))
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select date_trunc('month', current_date)::date as m0,
           (date_trunc('month', current_date) - interval '6 months')::date as m6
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

create function public.top_categories(p_book uuid, p_limit integer default 5)
returns table (category_id uuid, name text, bucket text, spent numeric(14,2),
               share_pct numeric(5,1), total_spent numeric(14,2), rank integer)
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select date_trunc('month', current_date)::date as m0,
           (date_trunc('month', current_date) - interval '6 months')::date as m6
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

revoke all on function public.bucket_distribution(uuid), public.top_categories(uuid, integer) from public, anon;
grant execute on function public.bucket_distribution(uuid), public.top_categories(uuid, integer) to authenticated;
