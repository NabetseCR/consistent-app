import { describe, expect, it } from 'vitest'
import { checkDump, expectedTables, isAgeEncrypted } from './check-backup'

const migration = `
create table public.trips (id uuid);
CREATE TABLE IF NOT EXISTS private.sent_reminders (kind text);
-- create table public.commented_out (id int);
`

const schemaFor = (...tables: string[]) =>
  tables.map((t) => `CREATE TABLE IF NOT EXISTS "${t.replace('.', '"."')}" (\n);`).join('\n')
const dataFor = (...tables: string[]) =>
  tables.map((t) => `COPY "${t.replace('.', '"."')}" ("id") FROM stdin;\n\\.`).join('\n')

const fullSchema = schemaFor('public.trips', 'private.sent_reminders')
const fullData = dataFor('auth.users', 'public.trips', 'private.sent_reminders')

describe('expectedTables', () => {
  it('reads every table a migration creates, ignoring comments', () => {
    expect(expectedTables([migration])).toEqual(['private.sent_reminders', 'public.trips'])
  })
})

describe('checkDump', () => {
  const tables = ['private.sent_reminders', 'public.trips']

  it('passes a complete dump', () => {
    expect(checkDump({ roles: '-- roles', schema: fullSchema, data: fullData }, tables)).toEqual([])
  })

  it('flags an empty file', () => {
    expect(checkDump({ roles: '', schema: fullSchema, data: fullData }, tables)).toContain('roles.sql is empty')
  })

  it('flags a table missing from the schema', () => {
    const problems = checkDump({ roles: '-- r', schema: schemaFor('public.trips'), data: fullData }, tables)
    expect(problems).toEqual(['schema.sql has no table private.sent_reminders'])
  })

  it('flags a table whose rows were not dumped', () => {
    const data = dataFor('auth.users', 'public.trips')
    expect(checkDump({ roles: '-- r', schema: fullSchema, data }, tables)).toEqual([
      'data.sql has no rows section for private.sent_reminders',
    ])
  })

  it('requires auth.users, which every owner_id points to', () => {
    const data = dataFor('public.trips', 'private.sent_reminders')
    expect(checkDump({ roles: '-- r', schema: fullSchema, data }, tables)).toEqual([
      'data.sql has no rows section for auth.users',
    ])
  })
})

describe('isAgeEncrypted', () => {
  it('accepts an age file', () => {
    expect(isAgeEncrypted(Buffer.from('age-encryption.org/v1\n-> X25519 abc\n'))).toBe(true)
  })

  it('rejects plaintext, gzip and empty files', () => {
    expect(isAgeEncrypted(Buffer.from('CREATE TABLE "public"."trips"'))).toBe(false)
    expect(isAgeEncrypted(Buffer.from([0x1f, 0x8b, 0x08, 0x00]))).toBe(false)
    expect(isAgeEncrypted(Buffer.alloc(0))).toBe(false)
  })
})
