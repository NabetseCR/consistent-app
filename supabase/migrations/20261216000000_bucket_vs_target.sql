-- FINANCES PR 8.1: bucket_vs_target, the 50/30/20 check.
--
-- One row per (book, month, bucket) for every month month_summary knows:
-- the bucket's planned and spent totals (summed from budget_vs_actual through
-- each category's bucket), the month's income, and both totals as a share of
-- that income next to the bucket's target_pct. With no income the percentages
-- are null rather than a division by zero.
--
-- Built on the two security_invoker views, and security_invoker itself, so the
-- tables' RLS (aal2 + book access) still decides what the caller sees.

create view public.bucket_vs_target with (security_invoker = true) as
with per_bucket as (
  select bva.book_id, bva.month, c.bucket_id, sum(bva.planned) as planned, sum(bva.spent) as spent
  from public.budget_vs_actual bva
  join public.categories c on c.id = bva.category_id and c.book_id = bva.book_id
  group by bva.book_id, bva.month, c.bucket_id
)
select
  ms.book_id,
  ms.month,
  bk.id                        as bucket_id,
  bk.target_pct,
  coalesce(pb.planned, 0)      as planned,
  coalesce(pb.spent, 0)        as spent,
  ms.income,
  case when ms.income > 0 then round(coalesce(pb.planned, 0) * 100 / ms.income, 1) end as planned_pct,
  case when ms.income > 0 then round(coalesce(pb.spent, 0) * 100 / ms.income, 1) end   as spent_pct
from public.month_summary ms
join public.buckets bk on bk.book_id = ms.book_id
left join per_bucket pb on pb.book_id = ms.book_id and pb.month = ms.month and pb.bucket_id = bk.id;

-- Read-only, never anon (Supabase's default privileges grant all).
revoke all on public.bucket_vs_target from anon, authenticated, service_role;
grant select on public.bucket_vs_target to authenticated, service_role;
