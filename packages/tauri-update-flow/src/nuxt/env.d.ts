// Just what the runtime plugin uses from Nuxt; the app's own generated types take over there.
declare module '#app' {
  import type { App } from 'vue'
  export function defineNuxtPlugin<T>(plugin: (nuxtApp: { vueApp: App }) => T): (nuxtApp: { vueApp: App }) => T
  export function useRuntimeConfig(): { public: { updateFlow?: Record<string, unknown> } }
}

interface ImportMeta {
  readonly dev: boolean
  /** Replaced by Vite in the consuming app; absent elsewhere. */
  readonly env?: { readonly DEV?: boolean }
}
