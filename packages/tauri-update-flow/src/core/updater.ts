import { createStore, type ReadonlyStore } from './store'
import type { InstallKind, PluginUpdate, UpdateInfo, UpdaterDeps, UpdateState } from './types'
import { shouldNotify } from './version'

export type Updater = {
  store: ReadonlyStore<UpdateState>
  checkNow(o: { manual: boolean }): Promise<void>
  download(): Promise<void>
  installAndRelaunch(): Promise<void>
  installOnExit(): Promise<boolean>
  dismiss(): void
  skip(): void
  isDownloaded(): boolean
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Update check state machine over tauri-plugin-updater. A startup check
 * (`manual: false`) never surfaces errors or "up to date"; one check, one
 * download and one install run at a time.
 */
export function createUpdater(deps: UpdaterDeps): Updater {
  const store = createStore<UpdateState>({ kind: 'idle' })
  const set = (next: UpdateState) => store.setState(next)
  let update: PluginUpdate | null = null
  let info: UpdateInfo | null = null
  let downloaded = false
  let checking: Promise<void> | null = null
  let checkingManually = false
  let downloading: Promise<void> | null = null
  let installing: Promise<boolean> | null = null

  async function runCheck(manual: boolean) {
    set({ kind: 'checking' })
    try {
      const found = await deps.check()
      if (!found || !shouldNotify({ version: found.version, skippedVersion: deps.skipped.get(), manual })) {
        set(found || !manual ? { kind: 'idle' } : { kind: 'upToDate' })
        return
      }
      const installKind: InstallKind = await deps.installKind()
      const releaseUrl = await deps.releaseUrl(found.version)
      update = found
      downloaded = false
      info = { version: found.version, currentVersion: found.currentVersion }
      if (found.date) info.date = found.date
      if (found.body) info.notes = found.body
      if (releaseUrl) info.releaseUrl = releaseUrl
      set({ kind: 'available', info, installKind })
    } catch (error) {
      set(manual ? { kind: 'error', message: messageOf(error) } : { kind: 'idle' })
    }
  }

  function checkNow(opts: { manual: boolean }): Promise<void> {
    // A download in flight or finished already is the newest update; checking again would drop it.
    if (downloading || downloaded) return Promise.resolve()
    if (checking) {
      // A manual check during the quiet startup check runs its own check after it, so it
      // reports "up to date" or the error and shows a skipped version.
      if (opts.manual && !checkingManually) return checking.then(() => checkNow(opts))
      return checking
    }
    checkingManually = opts.manual
    checking = runCheck(opts.manual).finally(() => (checking = null))
    return checking
  }

  async function runDownload() {
    if (!update || !info) return
    const current = info
    let received = 0
    let total: number | null = null
    set({ kind: 'downloading', info: current, received, total })
    try {
      await update.download((event) => {
        if (event.event === 'Started') total = event.data.contentLength ?? null
        if (event.event === 'Progress') received += event.data.chunkLength
        set({ kind: 'downloading', info: current, received, total })
      })
      downloaded = true
      set({ kind: 'ready', info: current })
    } catch (error) {
      set({ kind: 'error', message: messageOf(error), info: current })
    }
  }

  function download(): Promise<void> {
    downloading ??= runDownload().finally(() => (downloading = null))
    return downloading
  }

  /**
   * One install at a time; whoever asks first (restart button or quitting from
   * the tray) decides whether the app reopens afterwards.
   */
  function install(restartAfterInstall: boolean): Promise<boolean> {
    if (!update || !downloaded || !info) return Promise.resolve(false)
    if (installing) return installing
    const current = update
    set({ kind: 'installing', info })
    installing = (async () => {
      await (restartAfterInstall ? current.install() : current.install({ restartAfterInstall: false }))
      return true
    })().finally(() => (installing = null))
    return installing
  }

  async function installAndRelaunch() {
    if (installing) {
      await installing.catch(() => {})
      return
    }
    const current = info
    try {
      if (await install(true)) await deps.relaunch()
    } catch (error) {
      if (current) set({ kind: 'error', message: messageOf(error), info: current })
    }
  }

  /** Installs a downloaded update while the app quits, without reopening it; true if it did. */
  function installOnExit(): Promise<boolean> {
    return install(false)
  }

  /** "Later". A downloaded update stays ready (it still installs on quit), just out of sight. */
  function dismiss() {
    set(downloaded && info ? { kind: 'ready', info } : { kind: 'idle' })
  }

  /** Also drops a downloaded update: it is not installed on quit and later checks run again. */
  function skip() {
    if (info) deps.skipped.set(info.version)
    downloaded = false
    update = null
    info = null
    set({ kind: 'idle' })
  }

  return { store, checkNow, download, installAndRelaunch, installOnExit, dismiss, skip, isDownloaded: () => downloaded }
}
