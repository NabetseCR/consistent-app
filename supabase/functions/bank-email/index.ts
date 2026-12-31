// bank-email: the app's mailbox. The owner's Gmail rule forwards bank emails to
// a CloudMailin address, which posts each one here as JSON. What it says is
// logged (public.record_bank_email) and the owner gets a generic notification.
//
// The caller proves itself with BANK_INBOX_SECRET in the Authorization header.
// Status codes matter to the mail servers: 2xx is delivered, 4xx bounces the
// email back, 5xx makes them try again later. So anything that is not a bank
// email is still a 200, and only a failure worth retrying is a 500.
import { handleMail, type Incoming, type Recorded } from '../_shared/bank-core.ts'
import { deliver, isSecretKey } from '../_shared/push-core.ts'
import { adminClient, env, pushDeps } from '../_shared/push-sender.ts'

const MAX_BYTES = 1_500_000
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const token = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null
  // With no secret configured nothing matches: closed by default.
  if (!isSecretKey(token, [env('BANK_INBOX_SECRET')])) return json({ error: 'unauthorized' }, 401)
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BYTES) return json({ result: 'skipped' })

  let mail: Incoming
  try {
    const raw = await req.text()
    if (raw.length > MAX_BYTES) return json({ result: 'skipped' })
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return json({ result: 'skipped' })
    mail = parsed as Incoming
  } catch {
    return json({ error: 'invalid_json' }, 400)
  }

  try {
    const admin = adminClient()
    const result = await handleMail(
      {
        ownerEmail: env('BANK_INBOX_EMAIL'),
        async record(m) {
          const { data, error } = await admin.rpc('record_bank_email', {
            p_owner_email: env('BANK_INBOX_EMAIL'), p_message_id: m.message_id, p_received_at: new Date().toISOString(),
            p_sender: m.sender, p_subject: m.subject, p_status: m.status, p_kind: m.kind, p_amount: m.amount,
            p_currency: m.currency, p_merchant: m.merchant, p_occurred_on: m.occurred_on, p_card_last4: m.card_last4,
            p_action_url: m.action_url, p_auto: m.auto,
          })
          if (error) throw error
          return (data as Recorded[])[0]!
        },
        async notify(ownerId, payload) {
          await deliver(pushDeps(admin), ownerId, payload)
        },
      },
      mail,
    )
    return json({ result })
  } catch {
    return json({ error: 'not_recorded' }, 500) // no details: they could hold personal data
  }
})
