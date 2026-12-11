import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// `pnpm pwa:assets` generates the PNG icons the manifest needs from favicon.svg.
export default defineConfig({
  preset: minimal2023Preset,
  images: ['public/favicon.svg'],
})
