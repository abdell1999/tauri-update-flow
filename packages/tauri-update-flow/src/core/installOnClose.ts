import type { ReadonlyStore } from './store'
import type { UpdateState } from './types'

const PENDING_INSTALL = new Set<UpdateState['kind']>(['ready', 'installing'])

/** The part of Tauri's `CloseRequestedEvent` this needs. */
export type CloseEvent = { preventDefault(): void }

export type InstallOnCloseDeps = {
  store: ReadonlyStore<UpdateState>
  /** `getCurrentWindow().onCloseRequested`: resolves to the function that stops listening. */
  onCloseRequested: (handler: (event: CloseEvent) => Promise<void>) => Promise<() => void>
  /** False when the user cancels the warning about work in progress. */
  confirmBusy: () => Promise<boolean>
  installOnExit: () => Promise<boolean>
  /** `getCurrentWindow().destroy()`: closes the window without asking again. */
  destroy: () => Promise<void>
}

/**
 * "Later" after downloading, for apps that end by closing their window (no tray):
 * closing it by any route (title bar, Alt+F4, taskbar) installs the update without
 * reopening the app, then closes the window. The listener exists only while an
 * update is ready, because with a JS listener Tauri waits for the webview to answer
 * every close, and a frozen webview would then block closing.
 */
export function createInstallOnClose(deps: InstallOnCloseDeps): { dispose(): void } {
  let stop: (() => void) | null = null
  let generation = 0
  let handling: Promise<void> | null = null

  async function handleClose() {
    if (!(await deps.confirmBusy())) return
    try {
      await deps.installOnExit()
    } catch (error) {
      console.error('[tauri-update-flow] install on close failed', error)
    } finally {
      await deps.destroy()
    }
  }

  function onClose(event: CloseEvent): Promise<void> {
    // Always stopped here: the window closes only through `destroy`, once the install is done.
    event.preventDefault()
    handling ??= handleClose().finally(() => (handling = null))
    return handling
  }

  function listen() {
    const mine = ++generation
    void deps
      .onCloseRequested(onClose)
      .then((stopListening) => {
        if (mine === generation) stop = stopListening
        else stopListening()
      })
      .catch((error) => console.error('[tauri-update-flow] close listener failed', error))
  }

  function unlisten() {
    generation++
    stop?.()
    stop = null
  }

  const unsubscribe = deps.store.subscribe((next, prev) => {
    const pending = PENDING_INSTALL.has(next.kind)
    const wasPending = PENDING_INSTALL.has(prev.kind)
    if (pending && !wasPending) listen()
    else if (!pending && wasPending) unlisten()
  })
  if (PENDING_INSTALL.has(deps.store.getState().kind)) listen()

  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    unsubscribe()
    unlisten()
  }

  return { dispose }
}
