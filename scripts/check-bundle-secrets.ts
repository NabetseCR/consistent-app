/**
 * Last line of defense: scans the built bundle for anything that must never
 * reach a browser. Run in CI after `vite build`:  node scripts/check-bundle-secrets.ts dist
 *
 * The real controls are upstream (only VITE_* vars are bundled, secrets never get
 * that prefix, the service key isn't even configured in Vercel). This catches the
 * day someone gets that wrong.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Finding = { kind: string; preview: string }

const redact = (s: string) => `${s.slice(0, 12)}…(${s.length} chars)`

const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.([A-Za-z0-9_-]{5,})\.[A-Za-z0-9_-]+/g

function jwtRole(payloadPart: string): unknown {
  try {
    const payload: unknown = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'))
    return typeof payload === 'object' && payload !== null ? (payload as { role?: unknown }).role : undefined
  } catch {
    return undefined
  }
}

export function findSecretsInText(text: string): Finding[] {
  const findings: Finding[] = []

  for (const m of text.matchAll(/sb_secret_[A-Za-z0-9_-]{10,}/g)) {
    findings.push({ kind: 'supabase-secret-key', preview: redact(m[0]) })
  }
  for (const m of text.matchAll(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g)) {
    findings.push({ kind: 'private-key', preview: m[0] })
  }
  for (const m of text.matchAll(JWT_RE)) {
    if (m[1] !== undefined && jwtRole(m[1]) === 'service_role') {
      findings.push({ kind: 'service-role-jwt', preview: redact(m[0]) })
    }
  }
  return findings
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* walk(path)
    else yield path
  }
}

const TEXT_EXT = /\.(js|mjs|cjs|css|html|json|webmanifest|map|txt|svg)$/i

export function scanDirectory(dir: string): (Finding & { file: string })[] {
  const results: (Finding & { file: string })[] = []
  for (const file of walk(dir)) {
    if (!TEXT_EXT.test(file)) continue
    for (const f of findSecretsInText(readFileSync(file, 'utf8'))) {
      results.push({ ...f, file: relative(dir, file) })
    }
  }
  return results
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2] ?? 'dist'
  const results = scanDirectory(dir)
  if (results.length > 0) {
    console.error(`✗ ${results.length} secret(s) found in ${dir}:`)
    for (const r of results) console.error(`  ${r.file}: ${r.kind} ${r.preview}`)
    process.exit(1)
  }
  console.log(`✓ no secrets found in ${dir}`)
}
