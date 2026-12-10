import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'
import type { FlowDeps } from '../../src/core/bridge'
import type { PluginUpdate } from '../../src/core/types'
import { createUpdateFlowPlugin, useUpdateFlow, type UseUpdateFlow } from '../../src/vue'

const skippedVersion = { get: () => null, set: () => {} }

function fakeUpdate(): PluginUpdate {
  return {
    version: '1.10.0',
    currentVersion: '1.9.0',
    download: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
  } as unknown as PluginUpdate
}

function fakeDeps(found: PluginUpdate | null = fakeUpdate()): FlowDeps {
  return {
    check: vi.fn(async () => found),
    relaunch: vi.fn(async () => {}),
    invoke: vi.fn(async () => {
      throw new Error('plugin not found')
    }) as unknown as FlowDeps['invoke'],
    listen: vi.fn(async () => () => {}),
    platform: vi.fn(async () => 'windows'),
    openUrl: vi.fn(async () => {}),
  }
}

function mountWith(plugin: ReturnType<typeof createUpdateFlowPlugin> | null, captured: UseUpdateFlow[]) {
  const Probe = defineComponent({
    setup() {
      captured.push(useUpdateFlow())
      return () => h('div')
    },
  })
  const app = createApp({ render: () => h(Probe) })
  if (plugin) app.use(plugin)
  const el = document.createElement('div')
  app.mount(el)
  return app
}

beforeEach(() => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
})
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  vi.useRealTimers()
})

describe('plugin de Vue', () => {
  it('refleja los cambios de la tienda en state', async () => {
    const captured: UseUpdateFlow[] = []
    const app = mountWith(createUpdateFlowPlugin({ deps: fakeDeps(), skippedVersion, dev: false, autoStart: false }), captured)
    const flow = captured[0]
    expect(flow.state.value.kind).toBe('idle')
    await flow.checkNow()
    expect(flow.state.value.kind).toBe('available')
    expect(flow.bannerState.value.kind).toBe('available')
    expect(flow.confirm.value).toBeNull()
    app.unmount()
  })

  it('autoStart llama a start y lo limpia al desmontar la app', () => {
    vi.useFakeTimers()
    const deps = fakeDeps()
    const app = mountWith(createUpdateFlowPlugin({ deps, skippedVersion, dev: false }), [])
    app.unmount()
    vi.advanceTimersByTime(10000)
    // El temporizador de arranque se canceló: no hubo comprobación.
    expect(deps.check).not.toHaveBeenCalled()

    const deps2 = fakeDeps()
    const app2 = mountWith(createUpdateFlowPlugin({ deps: deps2, skippedVersion, dev: false }), [])
    vi.advanceTimersByTime(5000)
    expect(deps2.check).toHaveBeenCalledTimes(1)
    app2.unmount()
  })

  it('autoStart: false no arranca el flujo', () => {
    vi.useFakeTimers()
    const deps = fakeDeps()
    const app = mountWith(createUpdateFlowPlugin({ deps, skippedVersion, dev: false, autoStart: false }), [])
    vi.advanceTimersByTime(10000)
    expect(deps.check).not.toHaveBeenCalled()
    app.unmount()
  })

  it('useUpdateFlow sin plugin lanza', () => {
    expect(() => mountWith(null, [])).toThrow('tauri-update-flow: install createUpdateFlowPlugin first')
  })

  it('dos componentes comparten la misma instancia', () => {
    const captured: UseUpdateFlow[] = []
    const Probe = defineComponent({
      setup() {
        captured.push(useUpdateFlow())
        return () => h('div')
      },
    })
    const app = createApp({ render: () => [h(Probe), h(Probe)] })
    app.use(createUpdateFlowPlugin({ deps: fakeDeps(), skippedVersion, dev: false, autoStart: false }))
    app.mount(document.createElement('div'))
    expect(captured).toHaveLength(2)
    expect(captured[1].flow).toBe(captured[0].flow)
    expect(captured[1].state).toBe(captured[0].state)
    app.unmount()
  })

  it('state.value es el objeto crudo de la tienda y no se puede asignar', async () => {
    const captured: UseUpdateFlow[] = []
    const app = mountWith(createUpdateFlowPlugin({ deps: fakeDeps(), skippedVersion, dev: false, autoStart: false }), captured)
    const flow = captured[0]
    await flow.checkNow()
    expect(flow.state.value).toBe(flow.flow.state.getState())
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    ;(flow.state as { value: unknown }).value = { kind: 'idle' }
    warn.mockRestore()
    expect(flow.state.value).toBe(flow.flow.state.getState())
    app.unmount()
  })

  it('sin app.onUnmount la limpieza corre al desmontar, una sola vez', () => {
    vi.useFakeTimers()
    const deps = fakeDeps()
    const Probe = defineComponent({ render: () => h('div') })
    const app = createApp(Probe)
    ;(app as { onUnmount?: unknown }).onUnmount = undefined
    app.use(createUpdateFlowPlugin({ deps, skippedVersion, dev: false }))
    app.mount(document.createElement('div'))
    app.unmount()
    app.unmount()
    vi.advanceTimersByTime(10000)
    expect(deps.check).not.toHaveBeenCalled()
  })

  it('dos apps con el mismo plugin tienen flujos separados', () => {
    const plugin = createUpdateFlowPlugin({ deps: fakeDeps(), skippedVersion, dev: false, autoStart: false })
    const a: UseUpdateFlow[] = []
    const b: UseUpdateFlow[] = []
    const appA = mountWith(plugin, a)
    const appB = mountWith(plugin, b)
    expect(a[0].flow).not.toBe(b[0].flow)
    appA.unmount()
    appB.unmount()
  })
})
