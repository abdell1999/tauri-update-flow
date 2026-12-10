import { addComponent, addImports, addPlugin, createResolver, defineNuxtModule } from '@nuxt/kit'
import type { NuxtModule } from '@nuxt/schema'
import type { InstallKind } from '../core/types'

/**
 * Only what survives `runtimeConfig`. Functions (`isBusy`, `skippedVersion`, a `releaseUrl`
 * function, `deps`) are not accepted here: set them from your own plugin with
 * `useUpdateFlow().configure({ isBusy, skippedVersion, checkOnStartup })`.
 *
 * The runtime plugin and the registered components are client-only (empty on the server). Apps that call
 * `useUpdateFlow()` in their own SSR-rendered components must call it client-side, or it throws on the server.
 */
export type ModuleOptions = {
  checkOnStartup?: boolean
  startupDelayMs?: number
  intervalMs?: number
  /** Install a downloaded update when the window closes (apps without a tray). Default `false`. */
  installOnClose?: boolean
  /** Template with `{version}`. */
  releaseUrl?: string
  selfUpdatePlatforms?: string[]
  installKind?: InstallKind
  /** Start the flow when the app mounts. Default `true`. */
  autoStart?: boolean
  /** Add `tauri-update-flow/vue/style.css` to the app. Default `false`. */
  css?: boolean
}

const COMPONENTS = ['UpdateBanner', 'UpdateConfirmDialog', 'UpdateCheckButton']

const nuxtModule: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'tauri-update-flow',
    configKey: 'updateFlow',
    compatibility: { nuxt: '>=3.0.0' },
  },
  defaults: {},
  setup(options, nuxt) {
    const { css, ...runtimeOptions } = options
    const runtimeConfig = nuxt.options.runtimeConfig
    const publicConfig = (runtimeConfig.public ||= {})
    publicConfig.updateFlow = { ...(publicConfig.updateFlow as object | undefined), ...runtimeOptions }

    const { resolve } = createResolver(import.meta.url)
    addPlugin({ src: resolve('./runtime/plugin'), mode: 'client' })
    addImports({ name: 'useUpdateFlow', from: 'tauri-update-flow/vue' })
    for (const name of COMPONENTS) {
      addComponent({ name, export: name, filePath: 'tauri-update-flow/vue', mode: 'client' })
    }
    // Pre-bundled in dev, the auto-imports and the runtime plugin could get two copies of the injection key.
    const vite = (nuxt.options.vite ||= {})
    const optimizeDeps = (vite.optimizeDeps ||= {})
    optimizeDeps.exclude = [...(optimizeDeps.exclude ?? []), 'tauri-update-flow']
    if (css) nuxt.options.css.push('tauri-update-flow/vue/style.css')
  },
})

export default nuxtModule
