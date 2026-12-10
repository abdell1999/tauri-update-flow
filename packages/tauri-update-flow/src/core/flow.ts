import { createTauriBridge, defaultDeps, isSupported, localStorageSkipped, type FlowDeps } from './bridge'
import { createInstallOnClose } from './installOnClose'
import { createInstallOnExit } from './installOnExit'
import { createStore, type ReadonlyStore } from './store'
import type { InstallKind, SkippedVersionStore, UpdateState } from './types'
import { createUpdater } from './updater'

export type UpdateFlowOptions = {
  /** Read again when the startup timer fires. Default `true`. */
  checkOnStartup?: boolean | (() => boolean)
  /** Default `5000`. */
  startupDelayMs?: number
  /** Periodic quiet checks; off by default. */
  intervalMs?: number
  /**
   * For apps that end by closing their window (no tray): after «Later», closing the window
   * installs the update without reopening the app. Needs `core:window:allow-destroy`.
   * Default `false`. Leave it off when closing the window only hides it.
   */
  installOnClose?: boolean
  /** Default: `localStorage` under `tauri-update-flow:skipped`. */
  skippedVersion?: SkippedVersionStore
  /** Work a restart or quit would cut short; when true the flow asks first. */
  isBusy?: () => boolean | Promise<boolean>
  /** Template with `{version}`; ignored when the Rust plugin is present. */
  releaseUrl?: string | ((version: string) => string)
  installKind?: InstallKind | (() => Promise<InstallKind>)
  /** Default `['windows', 'linux']`; used only without the Rust plugin. */
  selfUpdatePlatforms?: string[]
  deps?: Partial<FlowDeps>
  /** Overrides `import.meta.env.DEV`; in dev the flow is unsupported. */
  dev?: boolean
}

export type ConfirmReason = 'restart' | 'quit'

export type SettingsCheckResult = { kind: 'upToDate' } | { kind: 'found' } | { kind: 'error'; message: string }

export type UpdateFlow = {
  supported: boolean
  state: ReadonlyStore<UpdateState>
  /** `state`, except `idle` while a downloaded update is hidden after «Later». */
  bannerState: ReadonlyStore<UpdateState>
  confirm: ReadonlyStore<{ reason: ConfirmReason } | null>
  answerConfirm(ok: boolean): void
  checkNow(o?: { manual?: boolean }): Promise<void>
  checkFromSettings(): Promise<SettingsCheckResult>
  /** Also "retry" after a failed download. */
  download(): Promise<void>
  restart(): Promise<void>
  later(): void
  restartLater(): void
  skip(): void
  openRelease(): Promise<void>
  configure(patch: Pick<UpdateFlowOptions, 'checkOnStartup' | 'isBusy' | 'skippedVersion'>): void
  start(): () => void
  dispose(): void
}

const IDLE: UpdateState = { kind: 'idle' }
/** What «Check now» answers in dev, a plain browser or Tauri mobile. */
const UNSUPPORTED_MESSAGE = 'Updates are only available in the packaged app.'
const noop = () => {}

function unsupportedFlow(): UpdateFlow {
  const state = createStore<UpdateState>(IDLE)
  return {
    supported: false,
    state,
    bannerState: state,
    confirm: createStore<{ reason: ConfirmReason } | null>(null),
    answerConfirm: noop,
    checkNow: async () => {},
    checkFromSettings: async () => ({ kind: 'error', message: UNSUPPORTED_MESSAGE }),
    download: async () => {},
    restart: async () => {},
    later: noop,
    restartLater: noop,
    skip: noop,
    openRelease: async () => {},
    configure: noop,
    start: () => noop,
    dispose: noop,
  }
}

/**
 * The app-level update flow: the banner state, the busy-work confirmation,
 * «Check now» from settings and installing on quit. Outside an installed Tauri
 * app it stays `idle` and touches nothing.
 */
export function createUpdateFlow(options: UpdateFlowOptions = {}): UpdateFlow {
  if (!isSupported({ dev: options.dev })) return unsupportedFlow()

  const live = {
    checkOnStartup: options.checkOnStartup ?? true,
    isBusy: options.isBusy,
    skippedVersion: options.skippedVersion ?? localStorageSkipped(),
  }
  const deps: FlowDeps = { ...defaultDeps(), ...options.deps }
  const bridge = createTauriBridge(deps, {
    selfUpdatePlatforms: options.selfUpdatePlatforms ?? ['windows', 'linux'],
    releaseUrl: options.releaseUrl,
    installKind: options.installKind,
  })
  const updater = createUpdater({
    check: () => deps.check(),
    relaunch: () => deps.relaunch(),
    installKind: () => bridge.installKind(),
    releaseUrl: (version) => bridge.releaseUrl(version),
    skipped: {
      get: () => live.skippedVersion.get(),
      set: (version) => live.skippedVersion.set(version),
    },
  })
  const state = updater.store

  /** «Later» after downloading: the banner hides, the update installs when the app quits. */
  let bannerHidden = false
  const bannerStore = createStore<UpdateState>(state.getState())
  const syncBanner = () => {
    const s = state.getState()
    bannerStore.setState(bannerHidden && s.kind === 'ready' ? IDLE : s)
  }
  const setBannerHidden = (hidden: boolean) => {
    bannerHidden = hidden
    syncBanner()
  }
  const unsubscribeBanner = state.subscribe(syncBanner)

  const confirm = createStore<{ reason: ConfirmReason } | null>(null)
  let pendingAnswer: ((ok: boolean) => void) | null = null

  function ask(reason: ConfirmReason): Promise<boolean> {
    pendingAnswer?.(false)
    confirm.setState({ reason })
    return new Promise((resolve) => (pendingAnswer = resolve))
  }

  function answerConfirm(ok: boolean) {
    const answer = pendingAnswer
    pendingAnswer = null
    confirm.setState(null)
    answer?.(ok)
  }

  /**
   * Resolves true right away when nothing is busy; otherwise asks. A synchronous
   * `isBusy` asks in the same tick. Never rejects: a failing `isBusy` counts as busy.
   */
  function confirmBusy(reason: ConfirmReason): Promise<boolean> {
    let busy: boolean | Promise<boolean>
    try {
      busy = live.isBusy?.() ?? false
    } catch (error) {
      console.error('[tauri-update-flow] isBusy failed', error)
      busy = true
    }
    if (typeof busy === 'boolean') return busy ? ask(reason) : Promise.resolve(true)
    return busy.then(
      (b) => (b ? ask(reason) : true),
      (error) => {
        console.error('[tauri-update-flow] isBusy failed', error)
        return ask(reason)
      },
    )
  }

  async function restart() {
    if (!(await confirmBusy('restart'))) return
    await updater.installAndRelaunch()
  }

  function download() {
    setBannerHidden(false)
    return updater.download()
  }

  function later() {
    updater.dismiss()
    // After a failed install the update is still downloaded: keep it out of sight too.
    if (state.getState().kind === 'ready') setBannerHidden(true)
  }

  async function openRelease() {
    const s = state.getState()
    if (!('info' in s) || !s.info) return
    try {
      await bridge.openRelease(s.info.version)
    } catch (error) {
      console.error('[tauri-update-flow] open release page failed', error)
    }
  }

  /** «Check now»: a found update shows as the banner, the rest is returned for the caller to show. */
  async function checkFromSettings(): Promise<SettingsCheckResult> {
    await updater.checkNow({ manual: true })
    const s = state.getState()
    if (s.kind === 'upToDate') {
      updater.dismiss()
      return { kind: 'upToDate' }
    }
    if (s.kind === 'error' && !s.info) {
      updater.dismiss()
      return { kind: 'error', message: s.message }
    }
    setBannerHidden(false)
    return { kind: 'found' }
  }

  const readCheckOnStartup = () =>
    typeof live.checkOnStartup === 'function' ? live.checkOnStartup() : live.checkOnStartup

  let running: (() => void) | null = null

  /** Startup: the delayed check, periodic checks and installing on quit. Returns the cleanup. */
  function start(): () => void {
    // Already running (a second mount, a hot reload): one set of timers and listeners is enough.
    if (running) return running
    let stopped = false
    // A reloaded webview leaves Rust believing an update is pending; this frontend has none yet.
    void bridge.setPending(false).catch(noop)
    // Asked again when the timer fires: the setting may be turned off in the meantime.
    const timer = readCheckOnStartup()
      ? setTimeout(() => {
          if (readCheckOnStartup()) void updater.checkNow({ manual: false })
        }, options.startupDelayMs ?? 5000)
      : null
    // Only from idle, so a periodic check never replaces what the user is looking at.
    const interval = options.intervalMs
      ? setInterval(() => {
          if (state.getState().kind === 'idle') void updater.checkNow({ manual: false })
        }, options.intervalMs)
      : null
    let gate: { dispose(): void } | null = null
    void bridge.hasRustPlugin().then((plugin) => {
      if (!plugin || stopped) return
      gate = createInstallOnExit({
        store: state,
        setPending: (pending) => bridge.setPending(pending),
        onQuitRequested: (handler) =>
          bridge.onQuitRequested(async () => {
            try {
              await handler()
            } catch (error) {
              console.error('[tauri-update-flow] quit handling failed', error)
            }
          }),
        confirmBusy: () => confirmBusy('quit'),
        installOnExit: () => updater.installOnExit(),
        confirmExit: () => bridge.confirmExit(),
        cancelExit: () => bridge.cancelExit(),
      })
    })
    const closer = options.installOnClose
      ? createInstallOnClose({
          store: state,
          onCloseRequested: (handler) =>
            deps.onCloseRequested
              ? deps.onCloseRequested(handler)
              : Promise.reject(new Error('deps.onCloseRequested is missing')),
          confirmBusy: () => confirmBusy('quit'),
          installOnExit: () => updater.installOnExit(),
          destroy: async () => {
            // The window goes away by itself: the Rust plugin must not hold the exit that follows.
            await bridge.setPending(false).catch(noop)
            await deps.destroyWindow?.()
          },
        })
      : null
    const cleanup = () => {
      if (stopped) return
      stopped = true
      running = null
      if (timer) clearTimeout(timer)
      if (interval) clearInterval(interval)
      gate?.dispose()
      closer?.dispose()
    }
    running = cleanup
    return cleanup
  }

  function dispose() {
    running?.()
    answerConfirm(false)
    unsubscribeBanner()
  }

  return {
    supported: true,
    state,
    bannerState: bannerStore,
    confirm,
    answerConfirm,
    checkNow: (o) => updater.checkNow({ manual: o?.manual ?? false }),
    checkFromSettings,
    download,
    restart,
    later,
    restartLater: () => setBannerHidden(true),
    skip: () => updater.skip(),
    openRelease,
    configure(patch) {
      if ('checkOnStartup' in patch) live.checkOnStartup = patch.checkOnStartup ?? true
      if ('isBusy' in patch) live.isBusy = patch.isBusy
      if ('skippedVersion' in patch) live.skippedVersion = patch.skippedVersion ?? localStorageSkipped()
    },
    start,
    dispose,
  }
}
