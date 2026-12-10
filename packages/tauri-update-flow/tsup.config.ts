import { cp } from 'node:fs/promises'
import { defineConfig } from 'tsup'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/vue/index.ts',
    'src/nuxt/module.ts',
    'src/nuxt/runtime/plugin.ts',
    'src/locales/index.ts',
  ],
  format: ['esm'],
  dts: true,
  clean: true,
  external: [/^@tauri-apps\//, 'tauri-update-flow/vue', 'vue', 'nuxt', '@nuxt/kit', '#app', '#imports'],
  async onSuccess() {
    await cp('src/vue/style.css', 'dist/vue/style.css')
  },
})
