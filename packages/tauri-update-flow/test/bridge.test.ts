import { afterEach, describe, expect, it, vi } from 'vitest'
import { CMD, QUIT_EVENT, createTauriBridge, defaultDeps, isSupported, localStorageSkipped } from '../src/core/bridge'
import type { FlowDeps } from '../src/core/bridge'

const loaded = vi.hoisted(() => [] as string[])

vi.mock('@tauri-apps/plugin-updater', () => {
  loaded.push('updater')
  return { check: async () => null }
})
vi.mock('@tauri-apps/plugin-process', () => {
  loaded.push('process')
  return { relaunch: async () => {} }
})
vi.mock('@tauri-apps/api/core', () => {
  loaded.push('core')
  return { invoke: async () => 'core-ok' }
})
vi.mock('@tauri-apps/api/event', () => {
  loaded.push('event')
  return { listen: async () => () => {} }
})
vi.mock('@tauri-apps/plugin-os', () => {
  loaded.push('os')
  return { platform: () => 'linux' }
})
vi.mock('@tauri-apps/plugin-opener', () => {
  loaded.push('opener')
  return { openUrl: async () => {} }
})

type Calls = Array<[string, Record<string, unknown> | undefined]>

function fakeDeps(o: { plugin?: boolean; kind?: string; platform?: string; urlFails?: boolean; url?: string | null } = {}) {
  const calls: Calls = []
  const opened: string[] = []
  const deps: FlowDeps = {
    check: vi.fn(async () => null),
    relaunch: vi.fn(async () => {}),
    invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args])
      if (!o.plugin) throw new Error('plugin not found')
      if (cmd === CMD.installKind) return (o.kind ?? 'self') as never
      if (cmd === CMD.releaseUrl) {
        if (o.urlFails) throw new Error('boom')
        return (o.url === undefined ? 'https://rust/1.2.3' : o.url) as never
      }
      return undefined as never
    }),
    listen: vi.fn(async () => () => {}),
    platform: vi.fn(async () => o.platform ?? 'windows'),
    openUrl: vi.fn(async (url: string) => {
      opened.push(url)
    }),
  }
  return { deps, calls, opened }
}

const base = { selfUpdatePlatforms: ['windows', 'linux'] }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('bridge', () => {
  it('usa install_kind de Rust cuando el plugin está', async () => {
    const { deps, calls } = fakeDeps({ plugin: true, kind: 'manual', platform: 'windows' })
    const bridge = createTauriBridge(deps, base)
    expect(await bridge.installKind()).toBe('manual')
    expect(await bridge.hasRustPlugin()).toBe(true)
    expect(calls.filter(([c]) => c === CMD.installKind)).toHaveLength(1)
    expect(deps.platform).not.toHaveBeenCalled()
  })

  it('sin plugin decide por la plataforma', async () => {
    const win = createTauriBridge(fakeDeps({ platform: 'windows' }).deps, base)
    expect(await win.hasRustPlugin()).toBe(false)
    expect(await win.installKind()).toBe('self')
    const mac = createTauriBridge(fakeDeps({ platform: 'macos' }).deps, base)
    expect(await mac.installKind()).toBe('manual')
  })

  it('la opción installKind manda sobre todo', async () => {
    const { deps } = fakeDeps({ plugin: true, kind: 'self' })
    expect(await createTauriBridge(deps, { ...base, installKind: 'manual' }).installKind()).toBe('manual')
    const fn = createTauriBridge(fakeDeps().deps, { ...base, installKind: async () => 'manual' })
    expect(await fn.installKind()).toBe('manual')
  })

  it('con plugin openRelease solo manda la versión', async () => {
    const { deps, calls, opened } = fakeDeps({ plugin: true })
    const bridge = createTauriBridge(deps, { ...base, releaseUrl: 'https://x/{version}' })
    await bridge.openRelease('1.2.3')
    expect(calls.at(-1)).toEqual([CMD.openReleasePage, { version: '1.2.3' }])
    expect(opened).toEqual([])
  })

  it('sin plugin abre la URL validada con plugin-opener', async () => {
    const { deps, opened } = fakeDeps()
    const bridge = createTauriBridge(deps, { ...base, releaseUrl: 'https://x/v{version}' })
    await bridge.openRelease('1.2.3-rc.1')
    expect(opened).toEqual(['https://x/v1.2.3-rc.1'])
    expect(await bridge.releaseUrl('1.2.3')).toBe('https://x/v1.2.3')
  })

  it('sin plugin y con versión no estricta no abre nada', async () => {
    const { deps, opened } = fakeDeps()
    const bridge = createTauriBridge(deps, { ...base, releaseUrl: 'https://x/{version}' })
    await bridge.openRelease('v1.2.3')
    await bridge.openRelease('1.2.3+build.5')
    expect(opened).toEqual([])
  })

  it('sin plantilla no hay releaseUrl', async () => {
    const { deps, opened } = fakeDeps()
    const bridge = createTauriBridge(deps, base)
    expect(await bridge.releaseUrl('1.2.3')).toBeUndefined()
    await bridge.openRelease('1.2.3')
    expect(opened).toEqual([])
  })

  it('con plugin releaseUrl viene de Rust y null pasa a undefined', async () => {
    expect(await createTauriBridge(fakeDeps({ plugin: true }).deps, base).releaseUrl('1.2.3')).toBe('https://rust/1.2.3')
    expect(await createTauriBridge(fakeDeps({ plugin: true, url: null }).deps, base).releaseUrl('1.2.3')).toBeUndefined()
  })

  it('releaseUrl resuelve undefined si Rust falla', async () => {
    const { deps } = fakeDeps({ plugin: true, urlFails: true })
    const bridge = createTauriBridge(deps, base)
    await expect(bridge.releaseUrl('1.2.3')).resolves.toBeUndefined()
    const broken = fakeDeps({ plugin: true }).deps
    broken.invoke = vi.fn(async () => {
      throw new Error('down')
    })
    await expect(createTauriBridge(broken, base).releaseUrl('1.2.3')).resolves.toBeUndefined()
  })

  it('avisa una vez (también en producción) si hay plugin y plantilla en TS', async () => {
    vi.stubEnv('DEV', false)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const bridge = createTauriBridge(fakeDeps({ plugin: true }).deps, { ...base, releaseUrl: 'https://x/{version}' })
    await bridge.releaseUrl('1.2.3')
    await bridge.releaseUrl('1.2.4')
    await bridge.openRelease('1.2.3')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('releaseUrl option is ignored')
    vi.unstubAllEnvs()
  })

  it('sin plugin, si plugin-os falla, avisa una vez y usa self', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { deps } = fakeDeps()
    deps.platform = vi.fn(async () => {
      throw new Error('os.platform not allowed')
    })
    const bridge = createTauriBridge(deps, base)
    expect(await bridge.installKind()).toBe('self')
    expect(await bridge.installKind()).toBe('self')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('plugin-os')
  })

  const probeError = (message: string) => {
    const { deps } = fakeDeps()
    deps.invoke = vi.fn(async () => {
      throw message
    })
    return deps
  }

  it.each([['plugin update-flow not found'], ['update-flow.install_kind not allowed. Plugin not found']])(
    'plugin ausente (%s): sin aviso',
    async (message) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const bridge = createTauriBridge(probeError(message), base)
      expect(await bridge.hasRustPlugin()).toBe(false)
      expect(await bridge.installKind()).toBe('self')
      expect(warn).not.toHaveBeenCalled()
    },
  )

  it.each([
    [
      'update-flow.install_kind not allowed. Permissions associated with this command: update-flow:allow-install-kind, update-flow:default',
    ],
    ['Command plugin:update-flow|install_kind not allowed by ACL'],
  ])('permiso denegado (%s): avisa una vez de la capability', async (message) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const bridge = createTauriBridge(probeError(message), base)
    expect(await bridge.hasRustPlugin()).toBe(false)
    await bridge.installKind()
    await bridge.setPending(true)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('update-flow:default')
  })

  it('sin plugin setPending no invoca nada', async () => {
    const { deps, calls } = fakeDeps()
    const bridge = createTauriBridge(deps, base)
    await bridge.hasRustPlugin()
    const before = calls.length
    await bridge.setPending(true)
    await bridge.confirmExit()
    await bridge.cancelExit()
    const stop = await bridge.onQuitRequested(async () => {})
    expect(typeof stop).toBe('function')
    stop()
    expect(calls).toHaveLength(before)
    expect(deps.listen).not.toHaveBeenCalled()
  })

  it('con plugin setPending, confirmExit, cancelExit y el evento van a Rust', async () => {
    const { deps, calls } = fakeDeps({ plugin: true })
    const bridge = createTauriBridge(deps, base)
    await bridge.setPending(true)
    await bridge.confirmExit()
    await bridge.cancelExit()
    expect(calls.slice(-3)).toEqual([
      [CMD.setPending, { pending: true }],
      [CMD.confirmExit, undefined],
      [CMD.cancelExit, undefined],
    ])
    const handler = vi.fn(async () => {})
    await bridge.onQuitRequested(handler)
    expect(deps.listen).toHaveBeenCalledWith(QUIT_EVENT, expect.any(Function))
  })
})

describe('localStorageSkipped', () => {
  it('guarda y lee con la clave por defecto', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    })
    const store = localStorageSkipped()
    expect(store.get()).toBeNull()
    store.set('1.2.3')
    expect(data.get('tauri-update-flow:skipped')).toBe('1.2.3')
    expect(store.get()).toBe('1.2.3')
  })

  it('localStorageSkipped sobrevive a un storage que lanza', () => {
    const boom = () => {
      throw new Error('denied')
    }
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom })
    const store = localStorageSkipped()
    expect(store.get()).toBeNull()
    expect(() => store.set('1.2.3')).not.toThrow()
  })
})

describe('isSupported', () => {
  it('isSupported es false sin window', () => {
    vi.stubGlobal('window', undefined)
    expect(isSupported({ dev: false })).toBe(false)
  })

  it('isSupported es false en dev', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    expect(isSupported({ dev: true })).toBe(false)
  })

  it('isSupported es false fuera de Tauri', () => {
    expect(isSupported({ dev: false })).toBe(false)
  })

  it.each([
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', 0],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', 5],
    ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', 5],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', 5],
  ])('isSupported es false en Tauri móvil (%s)', (userAgent, maxTouchPoints) => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints })
    expect(isSupported({ dev: false })).toBe(false)
  })

  it('isSupported sigue true en un Mac de escritorio', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
      maxTouchPoints: 0,
    })
    expect(isSupported({ dev: false })).toBe(true)
  })

  it('isSupported es true dentro de Tauri en producción', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    expect(isSupported({ dev: false })).toBe(true)
  })
})

describe('defaultDeps', () => {
  it('no carga ningún módulo de Tauri hasta usar un método', async () => {
    const deps = defaultDeps()
    expect(loaded).toEqual([])
    await deps.invoke('x')
    expect(loaded).toEqual(['core'])
    await deps.check()
    await deps.relaunch()
    await deps.listen('e', () => {})
    await expect(deps.platform()).resolves.toBe('linux')
    await deps.openUrl('https://x')
    expect([...loaded].sort()).toEqual(['core', 'event', 'opener', 'os', 'process', 'updater'])
  })
})
