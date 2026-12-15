import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import security from 'eslint-plugin-security'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'coverage', 'playwright-report', 'test-results', 'supabase/.temp'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  security.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // XSS is account takeover here (session lives in localStorage). Ban the
      // escape hatches outright; there is no legitimate use in this app.
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'dangerouslySetInnerHTML is banned (XSS = session theft).',
        },
        {
          selector: "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]",
          message: 'Direct HTML injection is banned (XSS = session theft).',
        },
      ],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      // Personal data must not end up in logs (SPEC §4).
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Plain JS imported into the generated service worker (workbox importScripts).
    files: ['public/push-sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    // Node scripts and tests may log and read files by variable path.
    files: ['scripts/**', 'tests/**', '**/*.test.{ts,tsx}', '*.config.ts'],
    rules: {
      'no-console': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-object-injection': 'off',
    },
  },
)
