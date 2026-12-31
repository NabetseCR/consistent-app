import { describe, expect, it, vi } from 'vitest'
import { cameFromOwner, handleMail, readBankEmail, textOf, type BankDeps, type Incoming, type Recorded } from './bank-core'

// Every name, number, amount and date here is made up; only the layout is a bank's.
const row = (label: string, value: string) => `<tr><td style="x">${label}</td>\r\n\t<td style="y">${value}</td></tr>`
const card = (over: Record<string, string> = {}) => {
  const v = { shop: 'SUPER VERDE #12', date: 'Mar 3, 2030, 08:00', brand: 'VISA', type: 'COMPRA', amount: 'CRC 12,500.00', ...over }
  return `<html><head><style>.a{color:red}</style></head><body><h5>A continuaci&oacute;n le detallamos la transacci&oacute;n realizada:</h5><table>
    ${row('Comercio:', v.shop)}${row('Ciudad y país:', 'CIUDAD EJEMPLO, Costa Rica')}${row('Fecha:', v.date)}${row(`${v.brand}:`, '************1234')}
    ${row('Autorización:', '000000')}${row('Referencia:', '000000')}${row('Tipo de Transacción:', v.type)}${row('Monto:', v.amount)}</table>
    <p>¿Tiene dudas sobre esta transacción?</p></body></html>`
}
const CARD = 'NotificacionBAC@baccredomatic.cr'
const SINPE = 'notificaciones@baccredomatic.cr'
const MUTUAL = 'NotificacionesGMSoft@grupomutual.fi.cr'
const IBAN = 'CR00XXXXXXXXXXXXXX1111'
const OTHER_IBAN = 'CR00XXXXXXXXXXXXXX2222'
const PHONE = '0******0'
const mutual = (way: string, accounts: string) => `<p>Grupo Mutual le comunica que ha sido ${way} un movimiento de fondos del servicio&nbsp;<span>CCD.</span></p>
  <p>El número de referencia es: 0000.</p>${accounts}<p><span>Monto: 1,234.50 dolares.</span></p>
  <p>Descripción:&nbsp;motivo de prueba.</p><p>L<span>a transferencia se realizó el día 04/03/2030 00:00.</span></p>`

describe('readBankEmail: BAC card', () => {
  it('reads a purchase', () => {
    expect(readBankEmail(CARD, textOf(card()))).toEqual({
      status: 'read', kind: 'expense', amount: '12500.00', currency: 'CRC', merchant: 'SUPER VERDE #12', occurred_on: '2030-03-03', card_last4: '1234',
    })
  })
  it('reads dollars, another brand and a two-digit year', () => {
    expect(readBankEmail(CARD, textOf(card({ amount: 'USD 10.50', brand: 'MASTERCARD', date: 'Ene 2, 30, 08:99' })))).toMatchObject({
      amount: '10.50', currency: 'USD', occurred_on: '2030-01-02', card_last4: '1234',
    })
  })
  it('reads a cash withdrawal as an expense', () => {
    expect(readBankEmail(CARD, textOf(card({ type: 'RETIRO ATM', shop: 'CAJERO EJEMPLO' })))).toMatchObject({ status: 'read', kind: 'expense' })
  })
  it.each(['DEVOLUCION', 'REVERSIÓN', 'ANULACION COMPRA'])('reads %s as a refund', (type) => {
    expect(readBankEmail(CARD, textOf(card({ type })))).toMatchObject({ status: 'read', kind: 'refund' })
  })
  it('does not guess a type it has never seen', () => {
    expect(readBankEmail(CARD, textOf(card({ type: 'OTRO' })))).toEqual({ status: 'unreadable' })
  })
  it.each(['CRC 12.500,00', 'CRC 1,25.00', 'CRC', 'CRC 0.00'])('does not guess the amount "%s"', (amount) => {
    expect(readBankEmail(CARD, textOf(card({ amount })))).toEqual({ status: 'unreadable' })
  })
  it('does not accept an impossible date', () => {
    expect(readBankEmail(CARD, textOf(card({ date: 'Feb 31, 2030, 08:00' })))).toEqual({ status: 'unreadable' })
  })
  it('decodes the shop name', () => {
    expect(readBankEmail(CARD, textOf(card({ shop: 'CAF&Eacute; &amp; PAN &#39;UNO&#39;' })))).toMatchObject({ merchant: "CAFÉ & PAN 'UNO'" })
  })
})

describe('readBankEmail: BAC SINPE', () => {
  it('reads SINPE Móvil sent', () => {
    const html = `<p>BAC le comunica que realiz&oacute; una transferencia SINPE M&oacute;vil desde su cuenta: ${IBAN} al tel&eacute;fono ${PHONE} por un monto de 2,000.00 Colones con el n&uacute;mero de referencia 0000 por concepto de  Prueba________, la cual se aplic&oacute;  correctamente el 05/03/2030 a las 08:00.</p>`
    expect(readBankEmail(SINPE, textOf(html))).toEqual({
      status: 'read', kind: 'expense', amount: '2000.00', currency: 'CRC', merchant: 'SINPE Prueba', occurred_on: '2030-03-05', card_last4: '1111',
    })
  })
  it('reads SINPE Móvil received, which names no account', () => {
    const html = `<p>BAC le comunica que recibi&oacute; una transferencia SINPE MOVIL con el n&uacute;mero de referencia 0000 a su n&uacute;mero de tel&eacute;fono ${PHONE} por un monto de 3,000.00 Colones por concepto otra prueba, la cual se aplic&oacute;  correctamente el 6/03/2030 a las 08:00.</p>`
    expect(readBankEmail(SINPE, textOf(html))).toEqual({
      status: 'read', kind: 'income', amount: '3000.00', currency: 'CRC', merchant: 'SINPE otra prueba', occurred_on: '2030-03-06', card_last4: 'sinpe',
    })
  })
  it('reads a transfer received', () => {
    const text = `BAC le comunica que recibió una transferencia SINPE con el número de referencia 0000, el día 07/03/2030 a las 08:00:00 a.m. horas, acreditando la cuenta IBAN ${IBAN} un monto de 4,000.25 Colones, por concepto de PERSONA EJEMPLO. Muchas gracias.`
    expect(readBankEmail(SINPE, text)).toEqual({
      status: 'read', kind: 'income', amount: '4000.25', currency: 'CRC', merchant: 'SINPE PERSONA EJEMPLO', occurred_on: '2030-03-07', card_last4: '1111',
    })
  })
  it('reads a transfer sent, in dollars', () => {
    const text = `BAC Credomatic le informa que la transferencia SINPE en tiempo real con el número de referencia 0000 se aplicó en la cuenta destino ${OTHER_IBAN} el 8/03/2030 a las 8:00 AM, debitando su cuenta IBAN ${IBAN} un monto de 5.00 Dólares por concepto de Motivo_de_prueba. Muchas gracias.`
    expect(readBankEmail(SINPE, text)).toEqual({
      status: 'read', kind: 'expense', amount: '5.00', currency: 'USD', merchant: 'SINPE Motivo de prueba', occurred_on: '2030-03-08', card_last4: '1111',
    })
  })
  it('without a reason, names no store: there is nothing to learn from', () => {
    const text = `BAC le comunica que realizó una transferencia SINPE Móvil desde su cuenta: ${IBAN} al teléfono ${PHONE} por un monto de 500.00 Colones con el número de referencia 0000 por concepto de ____, la cual se aplicó correctamente el 05/03/2030 a las 08:00.`
    expect(readBankEmail(SINPE, text)).toMatchObject({ status: 'read', merchant: null })
  })
})

describe('readBankEmail: Grupo Mutual', () => {
  const from = `<p>Cuenta origen:&nbsp;${IBAN}.</p>`
  const to = (iban: string) => `<p>Cuenta Destino:&nbsp;${iban}.</p>`
  it('reads money sent, from the origin account', () => {
    expect(readBankEmail(MUTUAL, textOf(mutual('enviado', to(OTHER_IBAN) + from)))).toEqual({
      status: 'read', kind: 'expense', amount: '1234.50', currency: 'USD', merchant: 'motivo de prueba', occurred_on: '2030-03-04', card_last4: '1111',
    })
  })
  it('reads money received, in the destination account', () => {
    expect(readBankEmail(MUTUAL, textOf(mutual('recibido', to(IBAN))))).toMatchObject({ kind: 'income', card_last4: '1111' })
  })
})

describe('readBankEmail: anything else', () => {
  it('a bank email in a new layout is unreadable, never guessed', () => {
    expect(readBankEmail(SINPE, 'Aviso: su monto es 5,000.00 Colones')).toEqual({ status: 'unreadable' })
  })
  it('someone else is not a bank', () => {
    expect(readBankEmail(`${CARD}.evil.test`, textOf(card()))).toBeNull()
  })
})

const mail = (over: Partial<Incoming> = {}): Incoming => ({
  headers: { from: `Notificación BAC <${CARD}>`, subject: 'Notificación de transacción', message_id: '<m1@bank.test>' },
  envelope: { from: 'ana.ejemplo+caf_=box=mailbox.test@gmail.com', spf: { result: 'pass', domain: 'gmail.com' } },
  html: card(), plain: '', ...over,
})

describe('cameFromOwner', () => {
  const ok = mail().envelope
  it('accepts what Gmail forwarded for the owner, with or without dots', () => {
    expect(cameFromOwner(ok, 'ana.ejemplo@gmail.com')).toBe(true)
    expect(cameFromOwner(ok, 'AnaEjemplo@gmail.com')).toBe(true)
  })
  it.each([
    ['another account', { ...ok, from: 'eve+caf_=box=mailbox.test@gmail.com' }],
    ['a direct email, even claiming to be the bank', { ...ok, from: CARD }],
    ['a failed sender check', { ...ok, spf: { result: 'fail', domain: 'gmail.com' } }],
    ['no sender check', { from: ok?.from }],
    ['no envelope', undefined],
  ])('refuses %s', (_, envelope) => {
    expect(cameFromOwner(envelope as Incoming['envelope'], 'ana.ejemplo@gmail.com')).toBe(false)
  })
})

function deps(result: Recorded['result'] = 'logged') {
  const record = vi.fn<BankDeps['record']>(async () => ({ result, owner_id: 'u1' }))
  const notify = vi.fn<BankDeps['notify']>(async () => {})
  return { record, notify, ownerEmail: 'ana.ejemplo@gmail.com' }
}

describe('handleMail', () => {
  it('records a purchase and notifies without details', async () => {
    const d = deps()
    expect(await handleMail(d, mail())).toBe('logged')
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({
      message_id: '<m1@bank.test>', sender: CARD.toLowerCase(), status: 'read', amount: '12500.00', auto: true, action_url: null,
    }))
    expect(d.notify).toHaveBeenCalledWith('u1', expect.objectContaining({ body: 'New transaction logged.', url: '/finances/transactions' }))
  })
  it.each([
    ['unsorted', 'New transaction logged. Tap to choose its category.'],
    ['waiting', 'A bank email needs you.'],
  ] as const)('%s asks for the owner', async (result, body) => {
    const d = deps(result)
    await handleMail(d, mail())
    expect(d.notify).toHaveBeenCalledWith('u1', expect.objectContaining({ body }))
  })
  it.each(['duplicate', 'ignored', 'linked'] as const)('%s stays quiet', async (result) => {
    const d = deps(result)
    await handleMail(d, mail())
    expect(d.notify).not.toHaveBeenCalled()
  })
  it('a transaction is safe even if the notification fails', async () => {
    const d = deps()
    d.notify.mockRejectedValue(new Error('push down'))
    expect(await handleMail(d, mail())).toBe('logged')
  })
  it('an email that skipped the owner’s mailbox is never logged by itself', async () => {
    const d = deps('waiting')
    await handleMail(d, mail({ envelope: { from: CARD } }))
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ auto: false }))
  })
  it('ignores and stores nothing from anyone else', async () => {
    const d = deps()
    expect(await handleMail(d, mail({ headers: { from: 'promo@shop.test', subject: 'Sale', message_id: 'x' } }))).toBe('skipped')
    expect(d.record).not.toHaveBeenCalled()
  })
  it('reads header names in any style, and plain text when there is no HTML', async () => {
    const d = deps()
    await handleMail(d, mail({ headers: { From: [CARD], Subject: 'x', 'Message-ID': '<m2>' }, html: null, plain: textOf(card()) }))
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ message_id: '<m2>', status: 'read' }))
  })
  it('passes on Gmail’s request to confirm the forwarding rule, with its link', async () => {
    const d = deps('waiting')
    await handleMail(d, mail({
      headers: { from: 'Gmail Team <forwarding-noreply@google.com>', subject: 'Gmail Forwarding Confirmation', message_id: 'g1' },
      html: null, plain: 'click the link: https://mail-settings.google.com/mail/vf-example%5D-x to confirm. To cancel https://mail-settings.google.com/mail/uf-example',
    }))
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({
      status: 'unreadable', action_url: 'https://mail-settings.google.com/mail/vf-example%5D-x', auto: false,
    }))
  })
  it('refuses a body that is not an email', async () => {
    await expect(handleMail(deps(), {} as Incoming)).resolves.toBe('skipped')
  })
})
