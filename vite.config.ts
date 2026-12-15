import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { buildCsp } from './config/csp'

/**
 * Injects a <meta> CSP narrowed to the exact Supabase project at build time.
 * Build only: the dev server needs inline HMR scripts.
 */
function cspMetaPlugin(supabaseUrl: string): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp({ supabaseUrl, forMeta: true }) },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const supabaseUrl = env.VITE_SUPABASE_URL ?? ''

  return {
    // Only VITE_* variables reach the bundle. Never prefix a secret with VITE_.
    envPrefix: 'VITE_',
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    build: {
      // No source maps in production: they'd publish the full source.
      sourcemap: false,
    },
    plugins: [
      react(),
      tailwindcss(),
      cspMetaPlugin(supabaseUrl),
      VitePWA({
        registerType: 'prompt',
        // Registered from the bundle by AppUpdate (virtual:pwa-register/react),
        // so there is no inline script and script-src stays 'self'.
        injectRegister: false,
        includeAssets: ['favicon.svg'],
        manifest: {
          name: 'ConsistentApp',
          short_name: 'Consistent',
          description: 'Personal life tracker',
          theme_color: '#0f172a',
          background_color: '#000000',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Precache the static app shell ONLY.
          globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
          navigateFallback: '/index.html',
          // SECURITY: no runtime caching. Supabase responses hold health and
          // financial data and must never be written to Cache Storage.
          runtimeCaching: [],
          // Push reminders: the push and notificationclick handlers (public/push-sw.js).
          importScripts: ['push-sw.js'],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
  }
})
