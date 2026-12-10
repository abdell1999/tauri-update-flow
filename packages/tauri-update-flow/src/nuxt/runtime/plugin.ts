import { defineNuxtPlugin, useRuntimeConfig } from '#app'
// The bare specifier, as the auto-imports and components use: one module, one UPDATE_FLOW_KEY.
import { createUpdateFlowPlugin } from 'tauri-update-flow/vue'

export default defineNuxtPlugin((nuxtApp) => {
  const options = useRuntimeConfig().public.updateFlow ?? {}
  nuxtApp.vueApp.use(createUpdateFlowPlugin({ ...options, dev: import.meta.dev }))
})
