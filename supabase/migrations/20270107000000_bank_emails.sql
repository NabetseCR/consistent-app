-- =============================================================================
-- Bank emails: transactions the owner confirms instead of typing.
--
-- A reader (service role) records what each bank email says. The owner sees it
-- in bank_inbox and CONFIRMS it; nothing is posted on its own. As with
-- recurring items, confirming is one ordinary transaction that carries the
-- link (bank_email_id), so a double tap cannot log it twice and deleting that
-- transaction brings the email back.
--
-- The email's text is never stored: only the fields below.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. account_cards: which account a card's movements belong to
-- ---------------------------------------------------------------------------
-- A card can charge in colones and in dollars, and an account holds a single
-- currency, so a card has one account per currency.
alter table public.accounts add constraint accounts_id_book_currency_key unique (id, book_id, currency);

create table public.account_cards (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books (id) on delete cascade,
  account_id uuid not null,
  currency   char(3) not null, -- the account's own: the foreign key says so
  last4      text not null check (last4 ~ '^[0-9]{4}$'), -- never the full number
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (book_id, last4, currency),
  foreign key (account_id, book_id, currency) references public.accounts (id, book_id, currency)
    on update cascade on delete cascade
);
create index account_cards_account_id_idx on public.account_cards (account_id);
select private.secure_book_table('public.account_cards');

-- ---------------------------------------------------------------------------
-- 2. bank_emails: what the bank said
-- ---------------------------------------------------------------------------
create table public.bank_emails (
  id           uuid primary key default gen_random_uuid(),
  book_id      uuid not null references public.books (id) on delete cascade,
  message_id   text not null check (length(message_id) between 1 and 200), -- the mailbox's id: an email enters once
  received_at  timestamptz not null,
  sender       text not null check (length(sender) between 1 and 200),
  subject      text check (length(subject) <= 200), -- so the owner can find one that could not be read
  status       text not null check (status in ('read', 'unreadable', 'ignored')),
  kind         text check (kind in ('expense', 'income', 'refund', 'declined')),
  amount       numeric(14,2) check (amount > 0),
  currency     char(3) check (currency ~ '^[A-Z]{3}$'),
  merchant     text check (length(merchant) between 1 and 200),
  -- "SUPER VERDE #12" and "Super  Verde 0047" are the same store: letters only.
  merchant_key text generated always as
                 (nullif(btrim(lower(regexp_replace(merchant, '[^[:alpha:]]+', ' ', 'g'))), '')) stored,
  occurred_on  date,
  card_last4   text check (card_last4 ~ '^[0-9]{4}$'),
  category_id  uuid, -- the reader's suggestion for a store not seen before
  dismissed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (id, book_id),
  unique (book_id, message_id),
  foreign key (category_id, book_id) references public.categories (id, book_id) on delete set null (category_id),
  constraint bank_emails_read_is_complete check (
    status <> 'read'
    or (kind is not null and kind <> 'declined'
        and amount is not null and currency is not null and occurred_on is not null))
);
create index bank_emails_merchant_key_idx on public.bank_emails (book_id, merchant_key);
create index bank_emails_category_id_idx on public.bank_emails (category_id) where category_id is not null;

select private.secure_book_table('public.bank_emails');
-- The owner reads and dismisses. Only the reader writes what the bank said, and
-- a deleted email would just be sent again.
revoke insert, update, delete on public.bank_emails from authenticated;
grant update (dismissed_at) on public.bank_emails to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Confirmed emails: the transaction carries the link
-- ---------------------------------------------------------------------------
alter table public.transactions
  add column bank_email_id uuid,
  add constraint transactions_bank_email_fk foreign key (bank_email_id, book_id)
    references public.bank_emails (id, book_id) on delete set null (bank_email_id);
create unique index transactions_bank_email_id_idx on public.transactions (bank_email_id)
  where bank_email_id is not null;

-- ---------------------------------------------------------------------------
-- 4. bank_inbox: what is waiting, with suggestions
-- ---------------------------------------------------------------------------
--   account_id   the card's account in the email's currency
--   category_id  what the owner last chose for this store, else the reader's
--                suggestion; there is no separate memory, so correcting a
--                transaction also corrects the next suggestion
--   match_id     a transaction already logged for the same money within 3 days
--                (by hand, or a recurring item): link it instead of adding one
create view public.bank_inbox with (security_invoker = true) as
select
  e.id, e.book_id, e.received_at, e.sender, e.subject, e.status, e.kind,
  e.amount, e.currency, e.merchant, e.occurred_on, e.card_last4,
  a.id as account_id,
  c.id as category_id,
  m.id as match_id
from public.bank_emails e
left join public.account_cards k
  on k.book_id = e.book_id and k.last4 = e.card_last4 and k.currency = e.currency
left join public.accounts a on a.id = k.account_id and a.archived_at is null
left join lateral (
  select t.category_id
  from public.bank_emails p
  join public.transactions t on t.bank_email_id = p.id and t.book_id = p.book_id
  where p.book_id = e.book_id and p.merchant_key = e.merchant_key
    and t.kind = case when e.kind = 'expense' then 'expense' else 'income' end
  order by t.updated_at desc, t.id
  limit 1
) last_choice on true
left join public.categories c
  on c.id = coalesce(last_choice.category_id, e.category_id) and c.book_id = e.book_id and c.archived_at is null
  and c.kind = case when e.kind = 'expense' then 'expense' else 'income' end
left join lateral (
  select t.id
  from public.transactions t
  where t.book_id = e.book_id and t.bank_email_id is null
    and t.amount = e.amount and t.currency = e.currency
    and t.occurred_on between e.occurred_on - 3 and e.occurred_on + 3
    and (t.kind in ('income', 'goal_withdrawal')) = (e.kind <> 'expense')
  order by abs(t.occurred_on - e.occurred_on), t.id
  limit 1
) m on true
where e.status <> 'ignored'
  and e.dismissed_at is null
  and not exists (select 1 from public.transactions t where t.bank_email_id = e.id and t.book_id = e.book_id);

revoke all on public.bank_inbox from public, anon, authenticated, service_role;
grant select on public.bank_inbox to authenticated, service_role;
