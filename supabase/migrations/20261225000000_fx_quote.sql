-- Store exchange rates as typed: "1 USD = 150 JPY" is quote 150.
--
-- Until now only the inverse was stored (rate_to_base = 1/quote, rounded to 6
-- decimals), which lost precision that grows with the quote: 150 JPY read back
-- as 149.99, and 1,000,000 IDR at 16,000 came out 0.8% off. Base amounts now
-- divide by the quote, which is exact to what was typed.
--
-- EXPAND step. The old inverse columns stay, kept in sync by triggers, so the
-- current app (which writes only the inverse) keeps working. Once the app
-- writes quotes, a later migration drops the inverse columns and these triggers.

-- 1. The quote that was most likely typed, from an old 6-decimal inverse: the
--    one with the fewest decimals that rounds back to it (0.001923 -> 520,
--    not 520.0208). Exact whenever the typed quote had up to 6 decimals and
--    is recoverable; otherwise the closest 6-decimal quote.
create function private.quote_from_rate(r numeric)
returns numeric
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  q numeric;
begin
  -- Not a rate: pass it through so the table's "> 0" check rejects it (23514).
  if r <= 0 then
    return r;
  end if;
  for d in 0..6 loop
    q := round(1 / r, d);
    if q > 0 and round(1 / q, 6) = r then
      return q;
    end if;
  end loop;
  return greatest(round(1 / r, 6), 0.000001);
end;
$$;
revoke all on function private.quote_from_rate(numeric) from public, anon, authenticated;

-- 2. fx_rates.quote
alter table public.fx_rates add column quote numeric(18,6);
update public.fx_rates set quote = private.quote_from_rate(rate_to_base);
alter table public.fx_rates
  alter column quote set not null,
  add constraint fx_rates_quote_positive check (quote > 0);

-- 3. transactions.fx_quote, and base amounts from it. Backfilling must not
--    touch updated_at: this is a storage change, not an edit by the owner.
alter table public.transactions add column fx_quote numeric(18,6);
alter table public.transactions disable trigger transactions_set_updated_at;
update public.transactions set fx_quote = private.quote_from_rate(fx_rate_to_base);
alter table public.transactions enable trigger transactions_set_updated_at;
alter table public.transactions
  alter column fx_quote set not null,
  add constraint transactions_fx_quote_positive check (fx_quote > 0);
-- Postgres 17: change the generated expression in place, so the views that
-- read amount_base stay as they are. Existing rows are recomputed and move
-- by cents toward the exact value (1,000,000 CRC at 520: 1,923.00 -> 1,923.08).
-- Generated columns are computed before CHECK constraints run, so a quote of 0
-- must yield null here; the "> 0" check then rejects the row (23514) instead
-- of the insert failing with a division by zero.
alter table public.transactions alter column amount_base
  set expression as (case when fx_quote > 0 then round(amount / fx_quote, 2) end);

-- 4. Keep the inverse in sync while the app still reads and writes it.
--    A write that sets only the inverse (today's app) gets its quote; any other
--    write derives the inverse from the quote. SECURITY DEFINER so the triggers
--    can call the private helper without app users getting access to it; they
--    only read and set fields of the row being written.
create function private.sync_fx_rate_quote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.quote is null then
      new.quote := private.quote_from_rate(new.rate_to_base);
    end if;
  elsif new.quote is not distinct from old.quote and new.rate_to_base is distinct from old.rate_to_base then
    new.quote := private.quote_from_rate(new.rate_to_base);
  end if;
  new.rate_to_base := case when new.quote > 0 then greatest(round(1 / new.quote, 6), 0.000001) else new.quote end;
  return new;
end;
$$;
revoke all on function private.sync_fx_rate_quote() from public, anon, authenticated;

create trigger fx_rates_sync_quote
  before insert or update on public.fx_rates
  for each row execute function private.sync_fx_rate_quote();

create function private.sync_tx_quote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.fx_quote is null then
      new.fx_quote := private.quote_from_rate(new.fx_rate_to_base);
    end if;
  elsif new.fx_quote is not distinct from old.fx_quote and new.fx_rate_to_base is distinct from old.fx_rate_to_base then
    new.fx_quote := private.quote_from_rate(new.fx_rate_to_base);
  end if;
  new.fx_rate_to_base := case when new.fx_quote > 0 then greatest(round(1 / new.fx_quote, 6), 0.000001) else new.fx_quote end;
  return new;
end;
$$;
revoke all on function private.sync_tx_quote() from public, anon, authenticated;

create trigger transactions_sync_quote
  before insert or update on public.transactions
  for each row execute function private.sync_tx_quote();
