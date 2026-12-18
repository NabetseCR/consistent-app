-- =============================================================================
-- Recurring items, part 4: a push on the due day.
--
-- claim_due_reminders() now also returns one notification per owner at 08:00
-- local time on a day with recurring items still to record ("2 recurring
-- items due today": no names or amounts on the lock screen). It opens
-- Transactions, where the Due card records or skips them. Logged in
-- private.sent_reminders like the others, so each day is sent once.
-- =============================================================================

alter table private.sent_reminders drop constraint sent_reminders_kind_check;
alter table private.sent_reminders add constraint sent_reminders_kind_check
  check (kind in ('dose', 'appointment', 'recurring'));

-- The sender runs as the service role and computes each item's dates.
grant execute on function public.recurrence_dates(text, int, date, date, date, date) to service_role;

create or replace function public.claim_due_reminders(p_now timestamptz default now())
returns table (owner_id uuid, kind text, title text, body text, url text, tag text)
language plpgsql
-- Invoker, like every function here: only the service role may execute it
-- (grants below), and the service role already bypasses RLS to read every
-- owner's doses and appointments.
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  o uuid;
begin
  -- Doses exist 14 days ahead once the app tops them up; do it here too, so
  -- reminders keep coming even if the app has not been opened for a while.
  for o in select distinct s.owner_id from public.push_subscriptions s loop
    perform private.insert_doses(o, null);
  end loop;

  delete from private.sent_reminders where fire_at < p_now - interval '2 days';

  return query
  with due_doses as (
    select d.id, d.owner_id, d.due_at
    from public.medication_doses d
    join public.medications m on m.id = d.medication_id and m.owner_id = d.owner_id
    where d.status = 'pending' and m.archived_at is null
      and d.due_at > p_now - interval '30 minutes' and d.due_at <= p_now
      and exists (select 1 from public.push_subscriptions s where s.owner_id = d.owner_id)
  ),
  claimed_doses as (
    insert into private.sent_reminders (kind, ref_id, fire_at, owner_id)
    select 'dose', id, due_at, owner_id from due_doses
    on conflict do nothing
    returning owner_id, fire_at
  ),
  due_appointments as (
    select a.id, a.owner_id, a.starts_at - make_interval(mins => r) as fire_at
    from public.appointments a
    cross join lateral unnest(a.remind_before) r
    where a.starts_at > p_now
      and a.starts_at - make_interval(mins => r) > p_now - interval '30 minutes'
      and a.starts_at - make_interval(mins => r) <= p_now
      and exists (select 1 from public.push_subscriptions s where s.owner_id = a.owner_id)
  ),
  claimed_appointments as (
    insert into private.sent_reminders (kind, ref_id, fire_at, owner_id)
    select 'appointment', id, fire_at, owner_id from due_appointments
    on conflict do nothing
    returning ref_id, fire_at
  ),
  -- Recurring items: once on the due day, at 08:00 in the owner's time zone,
  -- unless that date is already recorded or skipped, or the item is paused.
  due_recurring as (
    select i.id, b.owner_id, (t.day + time '08:00') at time zone p.timezone as fire_at
    from public.recurring_items i
    join public.books b on b.id = i.book_id
    join public.profiles p on p.owner_id = b.owner_id
    cross join lateral (select (p_now at time zone p.timezone)::date as day) t
    cross join lateral public.recurrence_dates(i.freq, i.every, i.starts_on, i.ends_on, t.day, t.day) d(due_on)
    where not i.paused and i.kind in ('income', 'expense')
      and (t.day + time '08:00') at time zone p.timezone > p_now - interval '30 minutes'
      and (t.day + time '08:00') at time zone p.timezone <= p_now
      and not exists (select 1 from public.transactions x where x.recurring_item_id = i.id and x.recurring_due_on = d.due_on)
      and not exists (select 1 from public.recurring_skips s where s.item_id = i.id and s.due_on = d.due_on)
      and exists (select 1 from public.push_subscriptions s where s.owner_id = b.owner_id)
  ),
  claimed_recurring as (
    insert into private.sent_reminders (kind, ref_id, fire_at, owner_id)
    select 'recurring', id, fire_at, owner_id from due_recurring
    on conflict do nothing
    returning owner_id, fire_at
  )
  -- Several doses at the same time make one notification.
  select c.owner_id, 'dose'::text, 'ConsistentApp'::text,
    case when count(*) = 1 then 'Medication due at ' else count(*) || ' medications due at ' end
      || to_char(c.fire_at at time zone p.timezone, 'HH24:MI'),
    '/'::text,
    'dose-' || extract(epoch from c.fire_at)::bigint
  from claimed_doses c
  join public.profiles p on p.owner_id = c.owner_id
  group by c.owner_id, c.fire_at, p.timezone
  union all
  select a.owner_id, 'appointment'::text, 'ConsistentApp'::text,
    'Appointment '
      || case (a.starts_at at time zone p.timezone)::date - (p_now at time zone p.timezone)::date
           when 0 then 'today'
           when 1 then 'tomorrow'
           else 'on ' || to_char(a.starts_at at time zone p.timezone, 'Dy, Mon FMDD')
         end
      || ' at ' || to_char(a.starts_at at time zone p.timezone, 'HH24:MI'),
    '/health/care'::text,
    'appointment-' || a.id || '-' || extract(epoch from c.fire_at)::bigint
  from claimed_appointments c
  join public.appointments a on a.id = c.ref_id
  join public.profiles p on p.owner_id = a.owner_id
  union all
  -- All of an owner's items for the day make one notification, with no names or amounts.
  select c.owner_id, 'recurring'::text, 'ConsistentApp'::text,
    case when count(*) = 1 then '1 recurring item due today' else count(*) || ' recurring items due today' end,
    '/finances/transactions'::text,
    'recurring-' || to_char(c.fire_at at time zone p.timezone, 'YYYY-MM-DD')
  from claimed_recurring c
  join public.profiles p on p.owner_id = c.owner_id
  group by c.owner_id, c.fire_at, p.timezone;
end;
$$;
