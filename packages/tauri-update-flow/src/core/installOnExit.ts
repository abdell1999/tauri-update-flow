import type { ReadonlyStore } from './store'
import type { UpdateState } from './types'

const PENDING_INSTALL = new Set<UpdateState['kind']>(['ready', 'installing'])

export type InstallOnExitDeps = {
  store: ReadonlyStore<UpdateState>
  /** `set_update_pending`: Rust holds real exits while this is true. */
  setPending: (pending: boolean) => Promise<void>
  /** `listen('quit-requested')`: resolves to the function that stops listening. */
  onQuitRequested: (handler: () => Promise<void>) => Promise<() => void>
  /** False when the user cancels the warning about work in progress. */
  confirmBusy: () => Promise<boolean>
  installOnExit: () => Promise<boolean>
  /** `confirm_exit`: lets the held exit through. */
  confirmExit: () => Promise<void>
  /** `cancel_exit`: the next quit asks again. */
  cancelExit: () => Promise<void>
}

/**
 * "Later" after downloading: the app keeps running in the tray, and the update
 * installs when it really quits (tray quit, app.exit). Rust holds those exits
 * only while an update is pending, and only after this listener exists.
 */
export function createInstallOnExit(deps: InstallOnExitDeps): { dispose(): void } {
  let stop: (() => void) | null = null
  let generation = 0
  let handling: Promise<void> | null = null

  async function handleQuit() {
    if (!(await deps.confirmBusy())) {
      await deps.cancelExit()
      return
    }
    try {
      await deps.installOnExit()
    } catch (error) {
      console.error('[tauri-update-flow] install on exit failed', error)
    } finally {
      await deps.confirmExit()
    }
  }

  function onQuit(): Promise<void> {
    handling ??= handleQuit().finally(() => (handling = null))
    return handling
  }

  function arm() {
    const mine = ++generation
    void deps
      .onQuitRequested(onQuit)
      .then(async (stopListening) => {
        if (mine !== generation) {
          stopListening()
          return
        }
        stop = stopListening
        await deps.setPending(true)
      })
      .catch((error) => console.error('[tauri-update-flow] quit listener failed', error))
  }

  function disarm() {
    generation++
    stop?.()
    stop = null
    void deps.setPending(false).catch(() => {})
  }

  const unsubscribe = deps.store.subscribe((next, prev) => {
    const pending = PENDING_INSTALL.has(next.kind)
    const wasPending = PENDING_INSTALL.has(prev.kind)
    if (pending && !wasPending) arm()
    else if (!pending && wasPending) disarm()
  })
  if (PENDING_INSTALL.has(deps.store.getState().kind)) arm()

  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    unsubscribe()
    if (PENDING_INSTALL.has(deps.store.getState().kind)) disarm()
  }

  return { dispose }
}
