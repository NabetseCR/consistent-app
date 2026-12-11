// Runs on `pnpm install` (the "prepare" script): points git at .githooks so
// the secret-scanning pre-commit hook is active in every clone.
import { execFileSync } from 'node:child_process'

try {
  execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' })
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' })
} catch {
  // Not a git checkout (e.g. a Vercel build): there is nothing to protect.
}
