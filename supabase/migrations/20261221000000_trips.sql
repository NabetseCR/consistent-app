-- TRIPS (step 5): trips, day-by-day itinerary, trip budget, packing and bookings.
--
-- Every table is book-secured (private.secure_book_table), like the ledger:
-- an expense's trip link is a composite FK (trip_id, book_id), so it can never
-- point into another book, and a future household shares trips with its money.
-- Unique keys start with book_id, so a duplicate can't reveal another book's
-- rows before RLS or the FK rejects the write.
--
-- Status is derived, never stored: a trip is 'planning' until the owner marks
-- it confirmed; after that the dates decide 'upcoming' / 'in_progress'. Any
-- trip whose dates are over is 'past'.

-- ---------------------------------------------------------------------------
-- 1. Label lists (destinations): 1–10 entries of 1–80 characters.
-- ---------------------------------------------------------------------------
create function private.valid_labels(labels text[], max_count int, max_len int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(labels) between 1 and max_count
     and coalesce((select bool_and(length(trim(l)) between 1 and max_len) from unnest(labels) as l), false)
$$;
revoke all on function private.valid_labels(text[], int, int) from public, anon;
grant execute on function private.valid_labels(text[], int, int) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table public.trips (
  id             uuid primary key default gen_random_uuid(),
  book_id        uuid not null references public.books (id) on delete cascade,
  name           text not null check (length(trim(name)) between 1 and 80),
  destinations   text[] not null check (private.valid_labels(destinations, 10, 80)),
  starts_on      date not null,
  ends_on        date not null,
  confirmed_at   timestamptz,
  local_currency char(3) check (local_currency ~ '^[A-Z]{3}$'),
  notes          text check (length(notes) <= 2000),
  created_by     uuid not null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, book_id),
  constraint trips_dates_in_order check (ends_on >= starts_on)
);

create table public.trip_itinerary_items (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books (id) on delete cascade,
  trip_id    uuid not null,
  day        date not null,
  starts_at  time,
  title      text not null check (length(trim(title)) between 1 and 120),
  location   text check (length(location) <= 200),
  notes      text check (length(notes) <= 2000),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (trip_id, book_id) references public.trips (id, book_id) on delete cascade
);
create index trip_itinerary_items_trip_day_idx on public.trip_itinerary_items (trip_id, day);

create table public.trip_budget_lines (
  id             uuid primary key default gen_random_uuid(),
  book_id        uuid not null references public.books (id) on delete cascade,
  trip_id        uuid not null,
  category_id    uuid not null,
  -- In the book's base (home) currency, like budget_lines.
  planned_amount numeric(14,2) not null check (planned_amount > 0),
  created_by     uuid not null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (book_id, trip_id, category_id),
  foreign key (trip_id, book_id)     references public.trips (id, book_id) on delete cascade,
  foreign key (category_id, book_id) references public.categories (id, book_id)
);
create index trip_budget_lines_category_id_idx on public.trip_budget_lines (category_id);

create table public.packing_templates (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, name)
);

create table public.packing_template_items (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references public.books (id) on delete cascade,
  template_id uuid not null,
  name        text not null check (length(trim(name)) between 1 and 120),
  position    int not null default 0,
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (book_id, template_id, name),
  foreign key (template_id, book_id) references public.packing_templates (id, book_id) on delete cascade
);

create table public.trip_packing_items (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books (id) on delete cascade,
  trip_id    uuid not null,
  name       text not null check (length(trim(name)) between 1 and 120),
  packed     boolean not null default false,
  position   int not null default 0,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (book_id, trip_id, name),
  foreign key (trip_id, book_id) references public.trips (id, book_id) on delete cascade
);

-- Text only (SPEC: no file uploads).
create table public.trip_bookings (
  id                uuid primary key default gen_random_uuid(),
  book_id           uuid not null references public.books (id) on delete cascade,
  trip_id           uuid not null,
  kind              text not null check (kind in ('flight', 'lodging', 'car', 'other')),
  provider          text not null check (length(trim(provider)) between 1 and 120),
  confirmation_code text check (length(confirmation_code) <= 60),
  starts_at         timestamptz,
  ends_at           timestamptz,
  -- Rendered as a link, so only http(s): never javascript: or data: URLs.
  url               text check (url ~* '^https?://[^\s]+$' and length(url) <= 500),
  notes             text check (length(notes) <= 2000),
  created_by        uuid not null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (trip_id, book_id) references public.trips (id, book_id) on delete cascade,
  constraint trip_bookings_times_in_order check (ends_at is null or starts_at is null or ends_at >= starts_at)
);
create index trip_bookings_trip_id_idx on public.trip_bookings (trip_id);

select private.secure_book_table('public.trips');
select private.secure_book_table('public.trip_itinerary_items');
select private.secure_book_table('public.trip_budget_lines');
select private.secure_book_table('public.packing_templates');
select private.secure_book_table('public.packing_template_items');
select private.secure_book_table('public.trip_packing_items');
select private.secure_book_table('public.trip_bookings');

create trigger trips_set_updated_at before update on public.trips
  for each row execute function private.set_updated_at();
create trigger trip_itinerary_items_set_updated_at before update on public.trip_itinerary_items
  for each row execute function private.set_updated_at();
create trigger trip_budget_lines_set_updated_at before update on public.trip_budget_lines
  for each row execute function private.set_updated_at();
create trigger packing_templates_set_updated_at before update on public.packing_templates
  for each row execute function private.set_updated_at();
create trigger packing_template_items_set_updated_at before update on public.packing_template_items
  for each row execute function private.set_updated_at();
create trigger trip_packing_items_set_updated_at before update on public.trip_packing_items
  for each row execute function private.set_updated_at();
create trigger trip_bookings_set_updated_at before update on public.trip_bookings
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. An itinerary day must fall inside its trip's dates.
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER: reads only the caller's own trip; a trip it can't see is
-- rejected by the composite FK anyway.
create function private.check_itinerary_day()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.trips t
    where t.id = new.trip_id and t.book_id = new.book_id
      and new.day not between t.starts_on and t.ends_on
  ) then
    raise exception 'itinerary day % is outside the trip dates', new.day using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_itinerary_day() from public, anon;

create trigger trip_itinerary_items_day_in_trip
  before insert or update of day, trip_id on public.trip_itinerary_items
  for each row execute function private.check_itinerary_day();

-- ---------------------------------------------------------------------------
-- 4. The trip link on transactions (the column has existed since the ledger).
-- ---------------------------------------------------------------------------
alter table public.transactions
  add constraint transactions_trip_by_kind check (trip_id is null or kind in ('income', 'expense')),
  -- Deleting a trip keeps its expenses in Finances, just unlinked.
  add constraint transactions_trip_fk foreign key (trip_id, book_id)
    references public.trips (id, book_id) on delete set null (trip_id);
create index transactions_trip_id_idx on public.transactions (trip_id) where trip_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Copy a packing template onto a trip (never twice the same item).
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER: RLS limits both the trip and the template to the caller's
-- books, so another book's template copies nothing.
create function public.copy_packing_template(p_trip uuid, p_template uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  added int;
begin
  insert into public.trip_packing_items (book_id, trip_id, name, position)
  select t.book_id, t.id, i.name,
         coalesce((select max(x.position) from public.trip_packing_items x where x.trip_id = t.id), 0)
           + row_number() over (order by i.position, i.name)
  from public.trips t
  join public.packing_template_items i on i.template_id = p_template and i.book_id = t.book_id
  where t.id = p_trip
    and not exists (
      select 1 from public.trip_packing_items x
      where x.book_id = t.book_id and x.trip_id = t.id and x.name = i.name
    )
  on conflict (book_id, trip_id, name) do nothing;
  get diagnostics added = row_count;
  return added;
end;
$$;
revoke all on function public.copy_packing_template(uuid, uuid) from public, anon;
grant execute on function public.copy_packing_template(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Views (security_invoker: they return only what the caller's RLS allows).
-- ---------------------------------------------------------------------------
-- Planned vs actual per category, in the book's home currency. Actual sums
-- amount_base of expenses linked to the trip, whatever currency they were in.
create view public.trip_budget with (security_invoker = true) as
with actual as (
  select t.trip_id, t.book_id, t.category_id, sum(t.amount_base) as actual
  from public.transactions t
  where t.kind = 'expense' and t.trip_id is not null
  group by t.trip_id, t.book_id, t.category_id
)
select
  coalesce(l.trip_id, a.trip_id)         as trip_id,
  coalesce(l.book_id, a.book_id)         as book_id,
  coalesce(l.category_id, a.category_id) as category_id,
  c.name                                 as category_name,
  coalesce(l.planned_amount, 0)          as planned,
  coalesce(a.actual, 0)                  as actual
from public.trip_budget_lines l
full join actual a
  on a.trip_id = l.trip_id and a.book_id = l.book_id and a.category_id = l.category_id
join public.categories c on c.id = coalesce(l.category_id, a.category_id);

create view public.trip_overview with (security_invoker = true) as
with tz as (
  select coalesce(
    (select (now() at time zone p.timezone)::date from public.profiles p where p.owner_id = (select auth.uid())),
    (now() at time zone 'UTC')::date) as today
)
select
  t.id as trip_id, t.book_id, t.name, t.destinations, t.starts_on, t.ends_on, t.confirmed_at,
  t.local_currency, t.notes,
  case
    when t.ends_on < tz.today       then 'past'
    when t.confirmed_at is null     then 'planning'
    when t.starts_on > tz.today     then 'upcoming'
    else 'in_progress'
  end as status,
  case when t.confirmed_at is not null and t.starts_on > tz.today then t.starts_on - tz.today end as days_until,
  coalesce(b.planned_total, 0) as planned_total,
  coalesce(b.actual_total, 0)  as actual_total,
  bk.base_currency             as currency
from public.trips t
cross join tz
join public.books bk on bk.id = t.book_id
left join (
  select trip_id, sum(planned) as planned_total, sum(actual) as actual_total
  from public.trip_budget group by trip_id
) b on b.trip_id = t.id;

grant select on public.trip_budget, public.trip_overview to authenticated, service_role;
