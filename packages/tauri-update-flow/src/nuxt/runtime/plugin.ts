import { defineNuxtPlugin, useRuntimeConfig } from '#app'
import { createUpdateFlowPlugin } from '../../vue/plugin'

export default defineNuxtPlugin((nuxtApp) => {
  const options = useRuntimeConfig().public.updateFlow ?? {}
  nuxtApp.vueApp.use(createUpdateFlowPlugin({ ...options, dev: import.meta.dev }))
})
