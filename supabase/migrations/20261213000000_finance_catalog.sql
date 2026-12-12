-- FINANCES PR 2: the finance catalog (accounts, buckets, categories, fx_rates)
--
-- Every table is book-secured (private.secure_book_table → can_access_book).
-- Shared shape:
--   book_id     owns the row; access follows the book, never the creator.
--   unique (id, book_id)  so children can use composite FKs. Foreign keys
--               bypass RLS, so a plain FK would let a row link to another
--               book's data by id.
--   created_by  audit only (who typed it). No policy ever reads it.
--
-- Money conventions (decision F1): amounts numeric(14,2) + currency on every
-- row, rates numeric(18,6). Bucket templates (50/30/20, ...) are client-side
-- constants, not seeded here.

-- ---------------------------------------------------------------------------
-- 1. accounts: where money lives
-- ---------------------------------------------------------------------------
create table public.accounts (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references public.books (id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  currency    char(3) not null check (currency ~ '^[A-Z]{3}$'),
  kind        text not null check (kind in ('checking', 'savings', 'cash', 'credit')),
  archived_at timestamptz,
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, book_id)
);

-- ---------------------------------------------------------------------------
-- 2. buckets: budget groups with a target share of income
-- ---------------------------------------------------------------------------
create table public.buckets (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references public.books (id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  kind        text not null check (kind in ('needs', 'savings', 'wants', 'other')),
  target_pct  numeric(5,2) not null default 0 check (target_pct between 0 and 100),
  sort_order  integer not null default 0,
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, name)
);

-- ---------------------------------------------------------------------------
-- 3. categories: belong to a bucket IN THE SAME BOOK (composite FK)
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references public.books (id) on delete cascade,
  bucket_id   uuid not null,
  name        text not null check (length(name) between 1 and 80),
  kind        text not null check (kind in ('expense', 'income')),
  archived_at timestamptz,
  sort_order  integer not null default 0,
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, name),
  foreign key (bucket_id, book_id) references public.buckets (id, book_id)
);
create index categories_bucket_id_idx on public.categories (bucket_id, book_id);

-- ---------------------------------------------------------------------------
-- 4. fx_rates: manual rates, only used to PREFILL a transaction's rate.
--    A transaction stores its own rate; editing these never rewrites history.
-- ---------------------------------------------------------------------------
create table public.fx_rates (
  id           uuid primary key default gen_random_uuid(),
  book_id      uuid not null references public.books (id) on delete cascade,
  currency     char(3) not null check (currency ~ '^[A-Z]{3}$'),
  rate_to_base numeric(18,6) not null check (rate_to_base > 0),
  valid_from   date not null,
  created_by   uuid not null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, currency, valid_from)
);

-- ---------------------------------------------------------------------------
-- 5. Secure and stamp every table
-- ---------------------------------------------------------------------------
select private.secure_book_table('public.accounts');
select private.secure_book_table('public.buckets');
select private.secure_book_table('public.categories');
select private.secure_book_table('public.fx_rates');

create trigger accounts_set_updated_at before update on public.accounts
  for each row execute function private.set_updated_at();
create trigger buckets_set_updated_at before update on public.buckets
  for each row execute function private.set_updated_at();
create trigger categories_set_updated_at before update on public.categories
  for each row execute function private.set_updated_at();
create trigger fx_rates_set_updated_at before update on public.fx_rates
  for each row execute function private.set_updated_at();
