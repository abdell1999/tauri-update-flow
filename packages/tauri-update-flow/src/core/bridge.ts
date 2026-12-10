import { releaseUrlFrom } from './version'
import type { InstallKind, PluginUpdate, SkippedVersionStore } from './types'

export const CMD = {
  installKind: 'plugin:update-flow|install_kind',
  releaseUrl: 'plugin:update-flow|release_url',
  openReleasePage: 'plugin:update-flow|open_release_page',
  setPending: 'plugin:update-flow|set_pending',
  confirmExit: 'plugin:update-flow|confirm_exit',
  cancelExit: 'plugin:update-flow|cancel_exit',
} as const

export const QUIT_EVENT = 'update-flow://quit-requested'

export type FlowDeps = {
  check(): Promise<PluginUpdate | null>
  relaunch(): Promise<void>
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>
  listen(event: string, handler: () => void): Promise<() => void>
  platform(): Promise<string>
  openUrl(url: string): Promise<void>
}

export type TauriBridge = {
  hasRustPlugin(): Promise<boolean>
  installKind(): Promise<InstallKind>
  releaseUrl(version: string): Promise<string | undefined>
  openRelease(version: string): Promise<void>
  setPending(pending: boolean): Promise<void>
  confirmExit(): Promise<void>
  cancelExit(): Promise<void>
  onQuitRequested(handler: () => Promise<void>): Promise<() => void>
}

type ReleaseUrlOption = string | ((version: string) => string)

const isDev = () => (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true

/** Official modules are imported on first use, so nothing from Tauri loads on the server or in a plain browser. */
export function defaultDeps(): FlowDeps {
  return {
    check: async () => (await import('@tauri-apps/plugin-updater')).check(),
    relaunch: async () => (await import('@tauri-apps/plugin-process')).relaunch(),
    invoke: async (cmd, args) => (await import('@tauri-apps/api/core')).invoke(cmd, args),
    listen: async (event, handler) => (await import('@tauri-apps/api/event')).listen(event, () => handler()),
    platform: async () => (await import('@tauri-apps/plugin-os')).platform(),
    openUrl: async (url) => (await import('@tauri-apps/plugin-opener')).openUrl(url),
  }
}

/** True only inside a Tauri window in production. */
export function isSupported(o: { dev?: boolean } = {}): boolean {
  if (typeof window === 'undefined') return false
  if (o.dev ?? isDev()) return false
  return '__TAURI_INTERNALS__' in window
}

export function localStorageSkipped(key = 'tauri-update-flow:skipped'): SkippedVersionStore {
  return {
    get() {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    set(version) {
      try {
        localStorage.setItem(key, version)
      } catch {
        // Storage unavailable: the version is offered again next launch.
      }
    },
  }
}

export function createTauriBridge(
  deps: FlowDeps,
  o: {
    selfUpdatePlatforms: string[]
    releaseUrl?: ReleaseUrlOption
    installKind?: InstallKind | (() => Promise<InstallKind>)
  },
): TauriBridge {
  /** The first `install_kind` call doubles as detection and its answer is reused. */
  let probe: Promise<{ plugin: true; kind: InstallKind } | { plugin: false }> | null = null
  const detect = () =>
    (probe ??= deps.invoke<InstallKind>(CMD.installKind).then(
      (kind) => ({ plugin: true as const, kind }),
      () => ({ plugin: false as const }),
    ))
  let warned = false

  const withPlugin = async (fn: () => Promise<unknown>) => {
    if ((await detect()).plugin) await fn()
  }

  return {
    async hasRustPlugin() {
      return (await detect()).plugin
    },

    async installKind() {
      if (typeof o.installKind === 'function') return o.installKind()
      if (o.installKind) return o.installKind
      const found = await detect()
      if (found.plugin) return found.kind
      return o.selfUpdatePlatforms.includes(await deps.platform()) ? 'self' : 'manual'
    },

    async releaseUrl(version) {
      try {
        if ((await detect()).plugin) {
          if (o.releaseUrl && !warned && isDev()) {
            warned = true
            console.warn('[tauri-update-flow] The Rust plugin decides the release URL; the releaseUrl option is ignored.')
          }
          return (await deps.invoke<string | null>(CMD.releaseUrl, { version })) ?? undefined
        }
        return releaseUrlFrom(o.releaseUrl, version)
      } catch {
        return undefined
      }
    },

    async openRelease(version) {
      if ((await detect()).plugin) {
        await deps.invoke(CMD.openReleasePage, { version })
        return
      }
      const url = releaseUrlFrom(o.releaseUrl, version)
      if (url) await deps.openUrl(url)
    },

    setPending: (pending) => withPlugin(() => deps.invoke(CMD.setPending, { pending })),
    confirmExit: () => withPlugin(() => deps.invoke(CMD.confirmExit)),
    cancelExit: () => withPlugin(() => deps.invoke(CMD.cancelExit)),

    async onQuitRequested(handler) {
      if (!(await detect()).plugin) return () => {}
      return deps.listen(QUIT_EVENT, () => {
        void handler()
      })
    },
  }
}
