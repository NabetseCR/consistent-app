/**
 * Guards for the scheduled backup (.github/workflows/backup.yml):
 *
 *   node scripts/check-backup.ts dump <dir>        roles.sql, schema.sql and data.sql are complete
 *   node scripts/check-backup.ts encrypted <file>  the file is age ciphertext, safe to upload
 *
 * "dump" catches a backup that ran but saved nothing useful (wrong database,
 * missing grants, a table added later). Every table a migration creates must
 * appear in both the schema and the data. "encrypted" is the last check before
 * upload: the dump holds TOTP secrets (auth.mfa_factors), so plaintext must
 * never leave the runner.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Dump = { roles: string; schema: string; data: string }

const CREATE_TABLE_RE = /^\s*create\s+table\s+(.+)$/gim
const IF_NOT_EXISTS_RE = /^if\s+not\s+exists\s+/i
const QUALIFIED_NAME_RE = /^([a-z_]+)\.([a-z_]+)/i

export function expectedTables(migrations: string[]): string[] {
  const tables = new Set<string>()
  for (const sql of migrations) {
    for (const [, rest = ''] of sql.matchAll(CREATE_TABLE_RE)) {
      const name = QUALIFIED_NAME_RE.exec(rest.replace(IF_NOT_EXISTS_RE, ''))
      if (name) tables.add(`${name[1]}.${name[2]}`.toLowerCase())
    }
  }
  return [...tables].sort()
}

const quoted = (table: string) => table.split('.').map((part) => `"${part}"`).join('.')

export function checkDump(dump: Dump, tables: string[]): string[] {
  const problems: string[] = []
  for (const [name, text] of Object.entries(dump)) {
    if (text.trim() === '') problems.push(`${name}.sql is empty`)
  }
  for (const table of tables) {
    if (!dump.schema.includes(`CREATE TABLE IF NOT EXISTS ${quoted(table)}`)) {
      problems.push(`schema.sql has no table ${table}`)
    }
  }
  for (const table of ['auth.users', ...tables]) {
    if (!dump.data.includes(`COPY ${quoted(table)} `)) {
      problems.push(`data.sql has no rows section for ${table}`)
    }
  }
  return problems
}

const AGE_HEADER = Buffer.from('age-encryption.org/v1\n')

export function isAgeEncrypted(bytes: Buffer): boolean {
  return bytes.length > AGE_HEADER.length && bytes.subarray(0, AGE_HEADER.length).equals(AGE_HEADER)
}

function fail(message: string): never {
  console.error(`✗ ${message}`)
  process.exit(1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, target] = process.argv.slice(2)
  if (target === undefined) fail('usage: check-backup.ts dump <dir> | encrypted <file>')

  if (mode === 'dump') {
    const dir = 'supabase/migrations'
    const migrations = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => readFileSync(join(dir, f), 'utf8'))
    const read = (name: string) => readFileSync(join(target, `${name}.sql`), 'utf8')
    const tables = expectedTables(migrations)
    const problems = checkDump({ roles: read('roles'), schema: read('schema'), data: read('data') }, tables)
    if (problems.length > 0) fail(`incomplete dump:\n  ${problems.join('\n  ')}`)
    console.log(`✓ dump has all ${tables.length} tables plus auth.users`)
  } else if (mode === 'encrypted') {
    if (!isAgeEncrypted(readFileSync(target))) fail(`${target} is not age ciphertext; refusing to upload`)
    console.log(`✓ ${target} is age ciphertext`)
  } else {
    fail(`unknown mode: ${mode}`)
  }
}
