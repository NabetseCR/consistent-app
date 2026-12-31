// Reads bank emails with fixed rules, shared by the Edge Function (Deno) and
// unit tests (Vitest). No AI and no guessing: an email that does not match its
// bank's layout exactly is "unreadable" and waits for the owner.
import type { PushPayload } from './push-core.ts'

export type Reading =
  | {
      status: 'read'
      kind: 'expense' | 'income' | 'refund'
      amount: string // exact decimal, never a float
      currency: string
      merchant: string | null
      occurred_on: string
      card_last4: string // or 'sinpe': received SINPE Móvil names no account
    }
  | { status: 'unreadable' }
const unreadable: Reading = { status: 'unreadable' }

// ---------------------------------------------------------------------------
// HTML to one line of text
// ---------------------------------------------------------------------------
const entities = new Map(Object.entries({
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ntilde: 'ñ', Ntilde: 'Ñ', uuml: 'ü', Uuml: 'Ü',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
}))
const MAX_TEXT = 20_000

export function textOf(html: string) {
  return html
    .replace(/<(style|script|title)\b[^>]*>[^]*?<\/\1>/gi, ' ')
    .replace(/<\/?(span|b|strong|i|em|a|font)\b[^>]*>/gi, '') // inline tags can split a word
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d{1,6}|[a-z]{2,8});/gi, (whole, name: string) =>
      name.startsWith('#') ? String.fromCodePoint(Number(name.slice(1))) : (entities.get(name) ?? whole))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT)
}

// ---------------------------------------------------------------------------
// Pieces: each returns null rather than guess
// ---------------------------------------------------------------------------
/** "12,500.00" only: a comma as the decimal mark would change the amount a hundredfold. */
function amountOf(raw: string | undefined) {
  const [whole = '', cents = '00', ...extra] = (raw ?? '').split('.')
  const [head = '', ...thousands] = whole.split(',')
  if (extra.length > 0 || !/^\d{2}$/.test(cents) || !thousands.every((g) => /^\d{3}$/.test(g))) return null
  if (!(thousands.length > 0 ? /^\d{1,3}$/ : /^\d{1,9}$/).test(head) || thousands.length > 3) return null
  const value = `${head}${thousands.join('')}.${cents}`
  return /[1-9]/.test(value) ? value : null
}

function currencyOf(word: string | undefined) {
  if (/^col[oó]n(es)?$/i.test(word ?? '')) return 'CRC'
  if (/^d[oó]lar(es)?$/i.test(word ?? '')) return 'USD'
  return null
}

function dateOf(year: number, month: number, day: number) {
  const d = new Date(Date.UTC(year, month - 1, day))
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d.toISOString().slice(0, 10) : null
}
function slashDate(raw: string | undefined) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw ?? '')
  return m ? dateOf(Number(m[3]), Number(m[2]), Number(m[1])) : null
}
const months = ['ene jan', 'feb', 'mar', 'abr apr', 'may', 'jun', 'jul', 'ago aug', 'sep set', 'oct', 'nov', 'dic dec']
/** "Ene 2, 2030", sometimes "Ene 2, 30". */
function wordDate(text: string) {
  const m = /Fecha: ([a-z]{3})[a-z]*\.? (\d{1,2}), (\d{4}|\d{2}),/i.exec(text)
  const month = m ? months.findIndex((names) => names.split(' ').includes(m[1]!.toLowerCase())) + 1 : 0
  return m && month > 0 ? dateOf(Number(m[3]!.padStart(4, '20')), month, Number(m[2])) : null
}

/** What the owner typed as the reason; banks fill it with underscores. */
function reasonOf(raw: string | undefined) {
  return (raw ?? '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 190)
}
const sinpeReason = (raw: string | undefined) => (reasonOf(raw) ? `SINPE ${reasonOf(raw)}` : null)

type Parts = {
  kind: 'expense' | 'income' | 'refund' | null
  amount: string | null
  currency: string | null
  merchant: string | null
  occurred_on: string | null
  card_last4: string | undefined
}
function reading({ kind, amount, currency, merchant, occurred_on, card_last4 }: Parts): Reading {
  if (!kind || !amount || !currency || !occurred_on || !card_last4) return unreadable
  return { status: 'read', kind, amount, currency, merchant, occurred_on, card_last4 }
}

// ---------------------------------------------------------------------------
// One reader per sender
// ---------------------------------------------------------------------------
function bacCard(text: string): Reading {
  const type = /Tipo de Transacción: (.{1,60}?) Monto:/i.exec(text)?.[1] ?? ''
  const money = /Monto: ([A-Z]{3}) ([\d.,]+)/.exec(text)
  return reading({
    kind: /DEVOLUCI|REVERSI|REVERSO|ANULACI|REEMBOLSO/i.test(type) ? 'refund' : /^(COMPRA|RETIRO)/i.test(type) ? 'expense' : null,
    amount: amountOf(money?.[2]),
    currency: money?.[1] ?? null,
    merchant: reasonOf(/Comercio: (.{1,200}?) Ciudad y país:/i.exec(text)?.[1]) || null,
    occurred_on: wordDate(text),
    card_last4: /\*{2,}[ *-]*(\d{4}) Autorización:/i.exec(text)?.[1],
  })
}

const bacSinpeLayouts: { kind: 'expense' | 'income'; pattern: RegExp }[] = [
  {
    kind: 'expense',
    pattern: /realizó una transferencia SINPE Móvil desde su cuenta: [A-Z0-9*]*?(?<account>\d{4}) al .{1,60}? por un monto de (?<amount>[\d.,]+) (?<currency>\S+) .{1,80}? por concepto de (?<reason>.{0,200}?), la cual se aplicó correctamente el (?<date>[\d/]+)/i,
  },
  {
    kind: 'income',
    pattern: /recibió una transferencia SINPE MOVIL .{1,160}? por un monto de (?<amount>[\d.,]+) (?<currency>\S+) por concepto (?:de )?(?<reason>.{0,200}?), la cual se aplicó correctamente el (?<date>[\d/]+)/i,
  },
  {
    kind: 'income',
    pattern: /recibió una transferencia SINPE con .{1,100}?, el día (?<date>[\d/]+) a las .{1,40}?, acreditando la cuenta IBAN [A-Z0-9*]*?(?<account>\d{4}) un monto de (?<amount>[\d.,]+) (?<currency>[^\s,]+), por concepto de (?<reason>.{0,200}?)\. Muchas gracias/i,
  },
  {
    kind: 'expense',
    pattern: /transferencia SINPE en tiempo real .{1,160}? el (?<date>[\d/]+) a las .{1,40}?, debitando su cuenta IBAN [A-Z0-9*]*?(?<account>\d{4}) un monto de (?<amount>[\d.,]+) (?<currency>\S+) por concepto de (?<reason>.{0,200}?)\. Muchas gracias/i,
  },
]
function bacSinpe(text: string): Reading {
  for (const { kind, pattern } of bacSinpeLayouts) {
    const g = pattern.exec(text)?.groups
    if (g) {
      return reading({
        kind, amount: amountOf(g.amount), currency: currencyOf(g.currency), merchant: sinpeReason(g.reason),
        occurred_on: slashDate(g.date), card_last4: g.account ?? 'sinpe',
      })
    }
  }
  return unreadable
}

function grupoMutual(text: string): Reading {
  const way = /ha sido (enviado|recibido) un movimiento de fondos/i.exec(text)?.[1]?.toLowerCase()
  const money = /Monto: ([\d.,]+) ([a-zó]+)\./i.exec(text)
  // The owner's own account: where the money left from, or where it arrived.
  const account = way === 'enviado' ? /Cuenta origen: [A-Z0-9*]*?(\d{4})\./i : /Cuenta Destino: [A-Z0-9*]*?(\d{4})\./i
  return reading({
    kind: way === 'enviado' ? 'expense' : way === 'recibido' ? 'income' : null,
    amount: amountOf(money?.[1]),
    currency: currencyOf(money?.[2]),
    merchant: reasonOf(/Descripción: (.{0,200}?)\.? La transferencia/i.exec(text)?.[1]) || null,
    occurred_on: slashDate(/se realizó el día ([\d/]+)/i.exec(text)?.[1]),
    card_last4: account.exec(text)?.[1],
  })
}

const banks = new Map<string, (text: string) => Reading>([
  ['notificacionbac@baccredomatic.cr', bacCard],
  ['notificaciones@baccredomatic.cr', bacSinpe],
  ['notificacionesgmsoft@grupomutual.fi.cr', grupoMutual],
])

/** Null when the sender is not one of the owner's banks. */
export function readBankEmail(sender: string, text: string): Reading | null {
  return banks.get(sender.toLowerCase())?.(text) ?? null
}

// ---------------------------------------------------------------------------
// The mailbox's webhook (CloudMailin, JSON format)
// ---------------------------------------------------------------------------
export type Incoming = {
  headers?: Record<string, unknown>
  envelope?: { from?: string | undefined; spf?: { result?: string; domain?: string } } | undefined
  html?: string | null
  plain?: string | null
}
export type RecordInput = {
  message_id: string
  sender: string
  subject: string | null
  status: Reading['status']
  kind: string | null
  amount: string | null
  currency: string | null
  merchant: string | null
  occurred_on: string | null
  card_last4: string | null
  action_url: string | null
  /** Only an email that provably came through the owner's own mailbox logs itself. */
  auto: boolean
}
export type Recorded = { result: 'logged' | 'unsorted' | 'linked' | 'waiting' | 'ignored' | 'duplicate'; owner_id: string }
export type BankDeps = {
  ownerEmail: string
  record(input: RecordInput): Promise<Recorded>
  notify(ownerId: string, payload: PushPayload): Promise<void>
}

const headerKey = (name: string) => name.toLowerCase().replace(/-/g, '_')
function header(mail: Incoming, name: string) {
  const found = Object.entries(mail.headers ?? {}).find(([k]) => headerKey(k) === name)?.[1]
  const value: unknown = Array.isArray(found) ? found[0] : found
  return typeof value === 'string' ? value.trim() : ''
}
const addressOf = (from: string) => (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim().toLowerCase()

/**
 * Anyone can write "From: the bank". Gmail forwards from
 * owner+caf_=mailbox=host@gmail.com, and the sender check (SPF) proves the
 * email really left Gmail, so only the owner's forwarded mail passes.
 */
export function cameFromOwner(envelope: Incoming['envelope'], ownerEmail: string) {
  const m = /^([^+@]+)\+caf_=[^@]+@gmail\.com$/i.exec(envelope?.from ?? '')
  const account = (local: string | undefined) => (local ?? '').toLowerCase().replace(/\./g, '')
  return !!m && envelope?.spf?.result?.toLowerCase() === 'pass' && account(m[1]) === account(ownerEmail.split('@')[0])
}

const GMAIL_CONFIRMATION = 'forwarding-noreply@google.com'
const confirmLink = /https:\/\/mail(?:-settings)?\.google\.com\/mail\/vf-[^\s"'<>]{1,900}/

// Generic by design: this shows on the lock screen.
const messages = new Map<Recorded['result'], string>([
  ['logged', 'New transaction logged.'],
  ['unsorted', 'New transaction logged. Tap to choose its category.'],
  ['waiting', 'A bank email needs you.'],
])

export async function handleMail(deps: BankDeps, mail: Incoming): Promise<Recorded['result'] | 'skipped'> {
  const sender = addressOf(header(mail, 'from'))
  const text = mail.html ? textOf(mail.html) : (mail.plain ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
  const confirmation = sender === GMAIL_CONFIRMATION
  const read = confirmation ? unreadable : readBankEmail(sender, text)
  if (!read) return 'skipped' // not a bank: nothing about it is stored

  const subject = header(mail, 'subject').slice(0, 200) || null
  const fields = read.status === 'read' ? read : { kind: null, amount: null, currency: null, merchant: null, occurred_on: null, card_last4: null }
  const { result, owner_id } = await deps.record({
    ...fields,
    message_id: (header(mail, 'message_id') || `${sender} ${header(mail, 'date')} ${subject}`).slice(0, 200),
    sender,
    subject,
    status: read.status,
    action_url: confirmation ? (confirmLink.exec(`${mail.plain ?? ''} ${mail.html ?? ''}`)?.[0] ?? null) : null,
    auto: read.status === 'read' && cameFromOwner(mail.envelope, deps.ownerEmail),
  })

  const body = messages.get(result)
  if (body) {
    // Already recorded: a failed notification must not make the mailbox send it again.
    await deps.notify(owner_id, { title: 'ConsistentApp', body, url: '/finances/transactions', tag: 'bank-email' }).catch(() => {})
  }
  return result
}
