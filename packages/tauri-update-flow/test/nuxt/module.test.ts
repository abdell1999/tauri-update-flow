import { beforeEach, describe, expect, it, vi } from 'vitest'

const kit = vi.hoisted(() => ({
  addPlugin: vi.fn(),
  addImports: vi.fn(),
  addComponent: vi.fn(),
}))

vi.mock('@nuxt/kit', () => ({
  defineNuxtModule: (def: unknown) => def,
  createResolver: () => ({ resolve: (p: string) => `/pkg/dist/nuxt/${p.replace('./', '')}` }),
  addPlugin: kit.addPlugin,
  addImports: kit.addImports,
  addComponent: kit.addComponent,
}))

import module from '../../src/nuxt/module'

type Def = {
  meta: { name: string; configKey: string; compatibility: { nuxt: string } }
  defaults: Record<string, unknown>
  setup(options: Record<string, unknown>, nuxt: unknown): void
}
const def = module as unknown as Def

function fakeNuxt(runtimeConfig: Record<string, unknown> = {}, vite: Record<string, unknown> = {}) {
  return { options: { runtimeConfig, css: [] as string[], vite } }
}

describe('nuxt module', () => {
  beforeEach(() => vi.clearAllMocks())

  it('declares its meta', () => {
    expect(def.meta).toMatchObject({
      name: 'tauri-update-flow',
      configKey: 'updateFlow',
      compatibility: { nuxt: '>=3.0.0' },
    })
  })

  it('registers the runtime plugin for the client only', () => {
    def.setup({}, fakeNuxt())
    expect(kit.addPlugin).toHaveBeenCalledWith({ src: '/pkg/dist/nuxt/runtime/plugin', mode: 'client' })
  })

  it('auto-imports useUpdateFlow from tauri-update-flow/vue', () => {
    def.setup({}, fakeNuxt())
    expect(kit.addImports).toHaveBeenCalledWith({ name: 'useUpdateFlow', from: 'tauri-update-flow/vue' })
  })

  it('registers the three components under their own names', () => {
    def.setup({}, fakeNuxt())
    const added = kit.addComponent.mock.calls.map(([c]) => c)
    expect(added).toEqual([
      { name: 'UpdateBanner', export: 'UpdateBanner', filePath: 'tauri-update-flow/vue', mode: 'client' },
      { name: 'UpdateConfirmDialog', export: 'UpdateConfirmDialog', filePath: 'tauri-update-flow/vue', mode: 'client' },
      { name: 'UpdateCheckButton', export: 'UpdateCheckButton', filePath: 'tauri-update-flow/vue', mode: 'client' },
    ])
  })

  it('puts the serializable options in runtimeConfig.public.updateFlow', () => {
    const nuxt = fakeNuxt({ public: { other: 1 } })
    def.setup(
      { checkOnStartup: false, startupDelayMs: 1000, intervalMs: 60000, releaseUrl: 'https://x/{version}', selfUpdatePlatforms: ['linux'], installKind: 'manual', autoStart: false },
      nuxt,
    )
    expect(nuxt.options.runtimeConfig.public).toEqual({
      other: 1,
      updateFlow: { checkOnStartup: false, startupDelayMs: 1000, intervalMs: 60000, releaseUrl: 'https://x/{version}', selfUpdatePlatforms: ['linux'], installKind: 'manual', autoStart: false },
    })
  })

  it('creates runtimeConfig.public when missing and keeps app-set runtime values', () => {
    const nuxt = fakeNuxt({ public: { updateFlow: { intervalMs: 5 } } })
    def.setup({ startupDelayMs: 10 }, nuxt)
    expect(nuxt.options.runtimeConfig.public).toEqual({ updateFlow: { intervalMs: 5, startupDelayMs: 10 } })
    const bare = fakeNuxt()
    def.setup({}, bare)
    expect(bare.options.runtimeConfig.public).toEqual({ updateFlow: {} })
  })

  it('keeps tauri-update-flow out of Vite pre-bundling so the plugin and the components share one module', () => {
    const nuxt = fakeNuxt({}, { optimizeDeps: { exclude: ['other'] } })
    def.setup({}, nuxt)
    expect(nuxt.options.vite).toEqual({ optimizeDeps: { exclude: ['other', 'tauri-update-flow'] } })
    const bare = fakeNuxt()
    def.setup({}, bare)
    expect(bare.options.vite).toEqual({ optimizeDeps: { exclude: ['tauri-update-flow'] } })
  })

  it('adds the stylesheet only with css: true', () => {
    const off = fakeNuxt()
    def.setup({}, off)
    expect(off.options.css).toEqual([])
    const on = fakeNuxt()
    def.setup({ css: true }, on)
    expect(on.options.css).toEqual(['tauri-update-flow/vue/style.css'])
  })
})
