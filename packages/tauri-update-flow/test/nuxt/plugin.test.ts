import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  config: { public: { updateFlow: {} as Record<string, unknown> } },
  created: vi.fn(),
}))

vi.mock('#app', () => ({
  defineNuxtPlugin: (fn: unknown) => fn,
  useRuntimeConfig: () => state.config,
}))
vi.mock('tauri-update-flow/vue', () => ({
  createUpdateFlowPlugin: (o: unknown) => {
    state.created(o)
    return { install: () => {} }
  },
}))

import plugin from '../../src/nuxt/runtime/plugin'

describe('nuxt runtime plugin', () => {
  beforeEach(() => vi.clearAllMocks())

  it('installs the vue plugin with the runtimeConfig options and dev', () => {
    state.config.public.updateFlow = { intervalMs: 1000, autoStart: false }
    const use = vi.fn()
    ;(plugin as unknown as (app: unknown) => void)({ vueApp: { use } })
    // Nuxt replaces import.meta.dev at build time, so under Vitest it is undefined; the key must still be passed.
    expect(state.created.mock.calls[0][0]).toEqual({ intervalMs: 1000, autoStart: false, dev: import.meta.dev })
    expect(Object.keys(state.created.mock.calls[0][0])).toContain('dev')
    expect(use).toHaveBeenCalledTimes(1)
  })

  it('copes with a missing updateFlow entry', () => {
    delete (state.config.public as Record<string, unknown>).updateFlow
    const use = vi.fn()
    ;(plugin as unknown as (app: unknown) => void)({ vueApp: { use } })
    expect(Object.keys(state.created.mock.calls[0][0])).toEqual(['dev'])
  })
})
