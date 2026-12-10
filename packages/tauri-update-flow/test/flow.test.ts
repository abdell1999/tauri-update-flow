import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CMD, QUIT_EVENT, type FlowDeps } from '../src/core/bridge'
import { createUpdateFlow, type UpdateFlowOptions } from '../src/core/flow'
import type { PluginUpdate, SkippedVersionStore } from '../src/core/types'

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
  return { invoke: async () => undefined }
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

const DELAY = 5000

function fakeUpdate(version = '1.10.0'): PluginUpdate {
  return {
    version,
    currentVersion: '1.9.0',
    download: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
  } as unknown as PluginUpdate
}

type SetupOptions = {
  found?: PluginUpdate | null
  checkFails?: boolean
  busy?: boolean
  plugin?: boolean
  options?: Omit<UpdateFlowOptions, 'deps' | 'dev'>
}

function setup(o: SetupOptions = {}) {
  const found = o.found === undefined ? fakeUpdate() : o.found
  const plugin = o.plugin ?? true
  let quitHandler: (() => void) | null = null
  const check = vi.fn(async () => {
    if (o.checkFails) throw new Error('offline')
    return found
  })
  const relaunch = vi.fn(async () => {})
  const invoke = vi.fn(async (cmd: string, _args?: Record<string, unknown>) => {
    if (!plugin) throw new Error('plugin not found')
    if (cmd === CMD.installKind) return 'self' as never
    if (cmd === CMD.releaseUrl) return null as never
    return undefined as never
  })
  const listen = vi.fn(async (_event: string, handler: () => void) => {
    quitHandler = handler
    return () => {
      if (quitHandler === handler) quitHandler = null
    }
  })
  let closeHandler: ((event: { preventDefault(): void }) => Promise<void>) | null = null
  const onCloseRequested = vi.fn(async (handler: (event: { preventDefault(): void }) => Promise<void>) => {
    closeHandler = handler
    return () => {
      if (closeHandler === handler) closeHandler = null
    }
  })
  const destroyWindow = vi.fn(async () => {})
  const deps: FlowDeps = {
    check,
    relaunch,
    invoke,
    listen,
    platform: vi.fn(async () => 'windows'),
    openUrl: vi.fn(async () => {}),
    onCloseRequested,
    destroyWindow,
  }
  let busy = o.busy ?? false
  let skipped: string | null = null
  const skippedVersion: SkippedVersionStore = { get: () => skipped, set: (v) => (skipped = v) }
  const flow = createUpdateFlow({
    skippedVersion,
    isBusy: () => busy,
    ...o.options,
    deps,
    dev: false,
  })
  return {
    flow,
    deps,
    check,
    relaunch,
    invoke,
    listen,
    found,
    setBusy: (b: boolean) => (busy = b),
    quit: async () => {
      quitHandler?.()
      await settle()
    },
    hasQuitListener: () => quitHandler !== null,
    onCloseRequested,
    destroyWindow,
    /** Closes the window; returns whether the close was stopped. */
    closeWindow: async () => {
      const event = { preventDefault: vi.fn() }
      const closing = closeHandler?.(event)
      await settle()
      return { stopped: event.preventDefault.mock.calls.length > 0, done: closing ?? Promise.resolve() }
    },
    hasCloseListener: () => closeHandler !== null,
  }
}

async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

beforeEach(() => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
})
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('createUpdateFlow startup', () => {
  beforeEach(() => vi.useFakeTimers())

  it('checks quietly a few seconds after starting', async () => {
    const s = setup()
    const stop = s.flow.start()
    expect(s.check).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.check).toHaveBeenCalledTimes(1)
    expect(s.flow.bannerState.getState().kind).toBe('available')
    stop()
  })

  it('clears a pending flag a reloaded webview left behind', async () => {
    const s = setup()
    const stop = s.flow.start()
    await settle()
    expect(s.invoke).toHaveBeenCalledWith(CMD.setPending, { pending: false })
    stop()
  })

  it('does not check when the setting is off', async () => {
    const s = setup({ options: { checkOnStartup: false } })
    const stop = s.flow.start()
    await vi.advanceTimersByTimeAsync(DELAY * 2)
    expect(s.check).not.toHaveBeenCalled()
    stop()
  })

  it('shows nothing when offline at startup', async () => {
    const s = setup({ checkFails: true })
    const stop = s.flow.start()
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.flow.bannerState.getState().kind).toBe('idle')
    stop()
  })

  it('turning the setting off during the delay cancels the check', async () => {
    let enabled = true
    const s = setup({ options: { checkOnStartup: () => enabled } })
    const stop = s.flow.start()
    enabled = false
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.check).not.toHaveBeenCalled()
    stop()
  })

  it('start() dos veces mientras corre no duplica nada y devuelve la misma limpieza', async () => {
    const s = setup({ found: null, options: { intervalMs: 60_000 } })
    const stop = s.flow.start()
    const again = s.flow.start()
    expect(again).toBe(stop)
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.check).toHaveBeenCalledTimes(1)
    await settle()
    expect(s.invoke.mock.calls.filter(([cmd]) => cmd === CMD.setPending)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(s.check).toHaveBeenCalledTimes(2)
    stop()
    const restarted = s.flow.start()
    expect(restarted).not.toBe(stop)
    restarted()
  })

  it('stopping before the delay cancels the check', async () => {
    const s = setup()
    s.flow.start()()
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.check).not.toHaveBeenCalled()
  })

  it('intervalMs repite búsquedas silenciosas y start() lo para al limpiar', async () => {
    const s = setup({ found: null, options: { intervalMs: 60_000 } })
    const stop = s.flow.start()
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000 * 2)
    expect(s.check).toHaveBeenCalledTimes(3)
    expect(s.flow.state.getState().kind).toBe('idle')
    stop()
    await vi.advanceTimersByTimeAsync(60_000 * 3)
    expect(s.check).toHaveBeenCalledTimes(3)
  })
})

describe('createUpdateFlow from Ajustes', () => {
  it('reports up to date and leaves no banner', async () => {
    const s = setup({ found: null })
    expect(await s.flow.checkFromSettings()).toEqual({ kind: 'upToDate' })
    expect(s.flow.bannerState.getState().kind).toBe('idle')
  })

  it('reports a failed check and leaves no banner', async () => {
    const s = setup({ checkFails: true })
    expect(await s.flow.checkFromSettings()).toEqual({ kind: 'error', message: 'offline' })
    expect(s.flow.bannerState.getState().kind).toBe('idle')
  })

  it('shows a found update as the banner, even after «Luego»', async () => {
    const s = setup()
    await s.flow.checkFromSettings()
    await s.flow.download()
    s.flow.restartLater()
    expect(s.flow.bannerState.getState().kind).toBe('idle')
    expect(s.flow.state.getState().kind).toBe('ready')
    expect(await s.flow.checkFromSettings()).toEqual({ kind: 'found' })
    expect(s.flow.bannerState.getState().kind).toBe('ready')
  })
})

describe('createUpdateFlow restart', () => {
  it('restarts straight away without a transfer', async () => {
    const s = setup()
    await s.flow.checkFromSettings()
    await s.flow.download()
    await s.flow.restart()
    expect(s.found!.install).toHaveBeenCalledTimes(1)
    expect(s.relaunch).toHaveBeenCalledTimes(1)
  })

  it('asks first with a transfer in progress and stays put on cancel', async () => {
    const s = setup({ busy: true })
    await s.flow.checkFromSettings()
    await s.flow.download()
    const restarting = s.flow.restart()
    expect(s.flow.confirm.getState()).toEqual({ reason: 'restart' })
    s.flow.answerConfirm(false)
    await restarting
    expect(s.flow.confirm.getState()).toBeNull()
    expect(s.found!.install).not.toHaveBeenCalled()
  })

  it('restarts after the user confirms the warning', async () => {
    const s = setup({ busy: true })
    await s.flow.checkFromSettings()
    await s.flow.download()
    const restarting = s.flow.restart()
    s.flow.answerConfirm(true)
    await restarting
    expect(s.found!.install).toHaveBeenCalledTimes(1)
  })

  it('una confirmación nueva responde false a la anterior', async () => {
    const s = setup({ busy: true })
    await s.flow.checkFromSettings()
    await s.flow.download()
    const first = s.flow.restart()
    const second = s.flow.restart()
    await first
    expect(s.found!.install).not.toHaveBeenCalled()
    expect(s.flow.confirm.getState()).toEqual({ reason: 'restart' })
    s.flow.answerConfirm(true)
    await second
    expect(s.found!.install).toHaveBeenCalledTimes(1)
  })

  it('configure cambia isBusy después de crearlo', async () => {
    const s = setup()
    await s.flow.checkFromSettings()
    await s.flow.download()
    s.flow.configure({ isBusy: async () => true })
    const restarting = s.flow.restart()
    await settle()
    expect(s.flow.confirm.getState()).toEqual({ reason: 'restart' })
    s.flow.answerConfirm(false)
    await restarting
    expect(s.found!.install).not.toHaveBeenCalled()
  })
})

describe('createUpdateFlow closing the window with «Luego» (installOnClose)', () => {
  it('is off by default: no close listener', async () => {
    const s = setup()
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    await settle()
    expect(s.onCloseRequested).not.toHaveBeenCalled()
    stop()
  })

  it('installs without reopening and then closes the window', async () => {
    const s = setup({ options: { installOnClose: true } })
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    expect(s.hasCloseListener()).toBe(false)
    await s.flow.download()
    s.flow.restartLater()
    await settle()
    expect(s.hasCloseListener()).toBe(true)
    const { stopped, done } = await s.closeWindow()
    await done
    expect(stopped).toBe(true)
    expect(s.found!.install).toHaveBeenCalledWith({ restartAfterInstall: false })
    expect(s.destroyWindow).toHaveBeenCalled()
    stop()
  })

  it('works without the Rust plugin too', async () => {
    const s = setup({ plugin: false, options: { installOnClose: true } })
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    await settle()
    const { done } = await s.closeWindow()
    await done
    expect(s.found!.install).toHaveBeenCalledWith({ restartAfterInstall: false })
    expect(s.destroyWindow).toHaveBeenCalled()
    stop()
  })

  it('asks about busy work and keeps the window open on cancel', async () => {
    const s = setup({ options: { installOnClose: true } })
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    await settle()
    s.setBusy(true)
    const { stopped, done } = await s.closeWindow()
    expect(stopped).toBe(true)
    expect(s.flow.confirm.getState()).toEqual({ reason: 'quit' })
    s.flow.answerConfirm(false)
    await done
    expect(s.found!.install).not.toHaveBeenCalled()
    expect(s.destroyWindow).not.toHaveBeenCalled()
    stop()
  })

  it('stopping the flow removes the close listener', async () => {
    const s = setup({ options: { installOnClose: true } })
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    await settle()
    stop()
    expect(s.hasCloseListener()).toBe(false)
  })
})

describe('createUpdateFlow quitting with «Luego»', () => {
  it('installs without reopening and lets the app exit', async () => {
    const s = setup()
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    s.flow.restartLater()
    await settle()
    expect(s.listen).toHaveBeenCalledWith(QUIT_EVENT, expect.any(Function))
    expect(s.invoke).toHaveBeenCalledWith(CMD.setPending, { pending: true })
    await s.quit()
    expect(s.found!.install).toHaveBeenCalledWith({ restartAfterInstall: false })
    expect(s.invoke).toHaveBeenLastCalledWith(CMD.confirmExit)
    stop()
  })

  it('warns about a transfer and cancels the exit when asked', async () => {
    const s = setup()
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    await settle()
    s.setBusy(true)
    const quitting = s.quit()
    await settle()
    expect(s.flow.confirm.getState()).toEqual({ reason: 'quit' })
    s.flow.answerConfirm(false)
    await quitting
    await settle()
    expect(s.found!.install).not.toHaveBeenCalled()
    expect(s.invoke).toHaveBeenLastCalledWith(CMD.cancelExit)
    stop()
  })

  it('sin plugin de Rust no arma la instalación al salir y later solo oculta', async () => {
    const s = setup({ plugin: false })
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    s.flow.later()
    await settle()
    expect(s.flow.state.getState().kind).toBe('ready')
    expect(s.flow.bannerState.getState().kind).toBe('idle')
    expect(s.listen).not.toHaveBeenCalled()
    expect(s.hasQuitListener()).toBe(false)
    expect(s.invoke).not.toHaveBeenCalledWith(CMD.setPending, expect.anything())
    stop()
  })
})

describe('createUpdateFlow without plugin-os', () => {
  it('sin plugin de Rust ni plugin-os la actualización encontrada se ofrece igual', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = setup({ plugin: false })
    ;(s.deps.platform as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('os.platform not allowed'))
    expect(await s.flow.checkFromSettings()).toEqual({ kind: 'found' })
    const state = s.flow.state.getState()
    expect(state.kind === 'available' && state.installKind).toBe('self')
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('createUpdateFlow later after a failed install', () => {
  it('hides the banner but keeps installing on quit', async () => {
    const s = setup()
    const stop = s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    ;(s.found!.install as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('installer failed'))
    await s.flow.restart()
    expect(s.flow.bannerState.getState().kind).toBe('error')
    s.flow.later()
    await settle()
    expect(s.flow.bannerState.getState().kind).toBe('idle')
    // The failed install disarmed it; «Later» arms installing on quit again.
    expect(s.invoke).toHaveBeenLastCalledWith(CMD.setPending, { pending: true })
    expect(await s.flow.checkFromSettings()).toEqual({ kind: 'found' })
    expect(s.flow.bannerState.getState().kind).toBe('ready')
    stop()
  })
})

describe('createUpdateFlow release page', () => {
  it('asks Rust to open the page of the offered version', async () => {
    const s = setup()
    await s.flow.checkFromSettings()
    await s.flow.openRelease()
    expect(s.invoke).toHaveBeenCalledWith(CMD.openReleasePage, { version: '1.10.0' })
  })

  it('versión no estricta: avisa sin releaseUrl y openRelease no abre nada', async () => {
    const s = setup({
      plugin: false,
      found: fakeUpdate('v1.2.3'),
      options: { releaseUrl: 'https://github.com/o/r/releases/tag/v{version}' },
    })
    expect(await s.flow.checkFromSettings()).toEqual({ kind: 'found' })
    const state = s.flow.state.getState()
    expect(state.kind).toBe('available')
    expect(state.kind === 'available' && state.info.releaseUrl).toBeUndefined()
    await s.flow.openRelease()
    expect(s.deps.openUrl).not.toHaveBeenCalled()
  })

  it('openRelease no rechaza si abrir la página falla', async () => {
    const s = setup()
    await s.flow.checkFromSettings()
    s.invoke.mockRejectedValueOnce(new Error('no browser'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(s.flow.openRelease()).resolves.toBeUndefined()
    expect(error).toHaveBeenCalledWith('[tauri-update-flow] open release page failed', expect.any(Error))
  })
})

describe('createUpdateFlow unsupported', () => {
  beforeEach(() => vi.useFakeTimers())

  it('no soportado: idle, start no programa nada y no toca deps', async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
    const boom = () => {
      throw new Error('must not be called')
    }
    const deps: FlowDeps = {
      check: vi.fn(boom),
      relaunch: vi.fn(boom),
      invoke: vi.fn(boom),
      listen: vi.fn(boom),
      platform: vi.fn(boom),
      openUrl: vi.fn(boom),
    }
    const skippedVersion = { get: vi.fn(boom), set: vi.fn(boom) }
    const isBusy = vi.fn(boom)
    const flow = createUpdateFlow({ deps, dev: false, skippedVersion, isBusy, intervalMs: 1000 })
    expect(flow.supported).toBe(false)
    const stop = flow.start()
    await vi.advanceTimersByTimeAsync(DELAY * 3)
    await flow.checkNow({ manual: true })
    expect(await flow.checkFromSettings()).toEqual({
      kind: 'error',
      message: 'Updates are only available in the packaged app.',
    })
    await flow.download()
    await flow.restart()
    flow.later()
    flow.restartLater()
    flow.skip()
    await flow.openRelease()
    flow.answerConfirm(true)
    stop()
    flow.dispose()
    expect(flow.state.getState()).toEqual({ kind: 'idle' })
    expect(flow.bannerState.getState()).toEqual({ kind: 'idle' })
    expect(flow.confirm.getState()).toBeNull()
    for (const fn of [...Object.values(deps), skippedVersion.get, skippedVersion.set, isBusy]) {
      expect(fn).not.toHaveBeenCalled()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('no soportado sin deps no carga ningún módulo de Tauri', async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
    const flow = createUpdateFlow({ dev: false })
    expect(flow.supported).toBe(false)
    flow.start()()
    await flow.checkNow()
    await flow.openRelease()
    expect(loaded).toEqual([])
  })

  it('dev: true lo desactiva dentro de Tauri', () => {
    const s = setup()
    expect(s.flow.supported).toBe(true)
    expect(createUpdateFlow({ dev: true, deps: s.deps }).supported).toBe(false)
  })
})

describe('createUpdateFlow skip and dispose', () => {
  it('skip guarda la versión en el skippedVersion configurado', async () => {
    const s = setup()
    const set = vi.fn()
    s.flow.configure({ skippedVersion: { get: () => null, set } })
    await s.flow.checkFromSettings()
    s.flow.skip()
    expect(set).toHaveBeenCalledWith('1.10.0')
    expect(s.flow.bannerState.getState().kind).toBe('idle')
  })

  it('dispose responde false a la confirmación pendiente y para lo arrancado', async () => {
    vi.useFakeTimers()
    const s = setup({ busy: true })
    s.flow.start()
    await s.flow.checkFromSettings()
    await s.flow.download()
    const restarting = s.flow.restart()
    s.flow.dispose()
    await restarting
    expect(s.found!.install).not.toHaveBeenCalled()
    expect(s.flow.confirm.getState()).toBeNull()
    await vi.advanceTimersByTimeAsync(DELAY)
    expect(s.check).toHaveBeenCalledTimes(1)
  })
})
