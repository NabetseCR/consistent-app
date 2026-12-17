/**
 * Runs the real .githooks/pre-commit against throwaway repos: a plain checkout
 * and a `git worktree`, where the hook used to scan nothing and pass. Needs
 * gitleaks or a running Docker, like the hook itself (CI has Docker).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Built at runtime from a low-entropy body: it matches the repo's sb_secret_
// rule, but no secret-shaped literal (or random-looking string that the
// generic-api-key rule would flag in CI) ever lives in this repo.
const fakeKey = ['sb', 'secret', 'x'.repeat(26)].join('_')
const repoRoot = process.cwd()
let base: string

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()

function newRepo(name: string): string {
  const dir = join(base, name)
  mkdirSync(dir)
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'hook@test.local')
  git(dir, 'config', 'user.name', 'Hook test')
  mkdirSync(join(dir, '.githooks'))
  copyFileSync(join(repoRoot, '.githooks/pre-commit'), join(dir, '.githooks/pre-commit'))
  copyFileSync(join(repoRoot, '.gitleaks.toml'), join(dir, '.gitleaks.toml'))
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '--no-verify', '-m', 'init')
  return dir
}

function stage(dir: string, path: string, content: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), content)
  git(dir, 'add', path)
}

/** Runs the hook the way git does: from the work tree root, through sh. */
function runHook(dir: string) {
  const result = spawnSync('sh', ['.githooks/pre-commit'], { cwd: dir, encoding: 'utf8', timeout: 170_000 })
  return { code: result.status, output: `${result.stdout}${result.stderr}` }
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'pre-commit-'))
})
afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

describe('pre-commit secret scan', { timeout: 180_000 }, () => {
  it('refuses a staged secret in a plain checkout', () => {
    const dir = newRepo('plain')
    stage(dir, 'src/config.ts', `export const key = '${fakeKey}'\n`)
    const { code, output } = runHook(dir)
    expect(code).not.toBe(0)
    expect(output).toMatch(/leaks? found|supabase-secret-key/i)
  })

  it('refuses a staged secret in a git worktree, where it used to scan nothing', () => {
    const main = newRepo('main-for-worktree')
    const tree = join(base, 'linked-worktree')
    git(main, 'worktree', 'add', '-q', '-b', 'feature', tree)
    stage(tree, 'src/config.ts', `export const key = '${fakeKey}'\n`)
    const { code, output } = runHook(tree)
    expect(code).not.toBe(0)
    expect(output).toMatch(/leaks? found|supabase-secret-key/i)
  })

  it('scans what is staged, not what is on disk', () => {
    const dir = newRepo('staged-only')
    stage(dir, 'src/config.ts', `export const key = '${fakeKey}'\n`)
    writeFileSync(join(dir, 'src/config.ts'), 'export const key = process.env.KEY\n') // unstaged fix
    expect(runHook(dir).code).not.toBe(0)
  })

  it('lets a clean commit through', () => {
    const dir = newRepo('clean')
    stage(dir, 'src/sum.ts', 'export const sum = (a: number, b: number) => a + b\n')
    const { code, output } = runHook(dir)
    expect(output).not.toMatch(/refused/i)
    expect(code).toBe(0)
  })

  it('still honours the path allowlist for the bundle scanner test fakes', () => {
    const dir = newRepo('allowlist')
    stage(dir, 'scripts/check-bundle-secrets.test.ts', `const fake = '${fakeKey}'\n`)
    expect(runHook(dir).code).toBe(0)
  })

  it('lets a commit that only deletes files through', () => {
    const dir = newRepo('delete-only')
    git(dir, 'rm', '-q', '.gitleaks.toml', '--cached')
    expect(runHook(dir).code).toBe(0)
  })
})
