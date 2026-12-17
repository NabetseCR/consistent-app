-- CONTRACT step of 20261225000000_fx_quote: the app now reads and writes only
-- the typed quote, so the lossy 6-decimal inverse and its sync machinery go.
-- Merge only once every running copy of the app writes quotes (an installed
-- PWA keeps the old bundle until its update prompt is accepted).

drop trigger fx_rates_sync_quote on public.fx_rates;
drop trigger transactions_sync_quote on public.transactions;
drop function private.sync_fx_rate_quote();
drop function private.sync_tx_quote();
drop function private.quote_from_rate(numeric);

alter table public.fx_rates drop column rate_to_base;
alter table public.transactions drop column fx_rate_to_base;

-- Rows written without a rate (goal withdrawals, debt payments) are in their
-- own currency at 1, as the inverse column's default of 1 used to say.
alter table public.transactions alter column fx_quote set default 1;
