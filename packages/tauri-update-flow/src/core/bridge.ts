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
  /** Used only with `installOnClose`. Default: `getCurrentWindow().onCloseRequested`. */
  onCloseRequested?(handler: (event: { preventDefault(): void }) => Promise<void>): Promise<() => void>
  /** Used only with `installOnClose`. Default: `getCurrentWindow().destroy()`. */
  destroyWindow?(): Promise<void>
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

// Written plainly so Vite (and Vitest's stubEnv) can replace it.
const isDev = () => import.meta.env?.DEV === true

/** Official modules are imported on first use, so nothing from Tauri loads on the server or in a plain browser. */
export function defaultDeps(): FlowDeps {
  return {
    check: async () => (await import('@tauri-apps/plugin-updater')).check(),
    relaunch: async () => (await import('@tauri-apps/plugin-process')).relaunch(),
    invoke: async (cmd, args) => (await import('@tauri-apps/api/core')).invoke(cmd, args),
    listen: async (event, handler) => (await import('@tauri-apps/api/event')).listen(event, () => handler()),
    platform: async () => (await import('@tauri-apps/plugin-os')).platform(),
    openUrl: async (url) => (await import('@tauri-apps/plugin-opener')).openUrl(url),
    onCloseRequested: async (handler) =>
      (await import('@tauri-apps/api/window')).getCurrentWindow().onCloseRequested(handler),
    destroyWindow: async () => (await import('@tauri-apps/api/window')).getCurrentWindow().destroy(),
  }
}

/**
 * Tauri mobile (Android, iOS) has no in-app updater: the stores update the app. Read from the
 * user agent so plugin-os is not loaded just to know; an iPad asking for the desktop site
 * reports «Macintosh» but has a touch screen.
 */
function isMobile(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent ?? ''
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)
}

/** True only inside a desktop Tauri window in production. */
export function isSupported(o: { dev?: boolean } = {}): boolean {
  if (typeof window === 'undefined') return false
  if (o.dev ?? isDev()) return false
  return '__TAURI_INTERNALS__' in window && !isMobile()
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

/** Tauri's answers when `update-flow` is not registered (release: unknown plugin; debug ACL: no manifest). */
const PLUGIN_MISSING = /plugin (update-flow )?not found/i

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const warnOnce = () => {
  let warned = false
  return (message: string) => {
    if (warned) return
    warned = true
    console.warn(`[tauri-update-flow] ${message}`)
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
  const warnDenied = warnOnce()
  const warnPlatform = warnOnce()
  const warnReleaseUrl = warnOnce()
  const detect = () =>
    (probe ??= deps.invoke<InstallKind>(CMD.installKind).then(
      (kind) => ({ plugin: true as const, kind }),
      (error) => {
        const message = messageOf(error)
        // Anything but "plugin not found" means the plugin may be there but unusable: say so, since
        // install-on-exit silently turns off. Release builds answer "not allowed by ACL" both when the
        // crate is missing and when the capability lacks the permission, so the hint stays conditional.
        if (!PLUGIN_MISSING.test(message)) {
          warnDenied(
            `Could not reach the Rust plugin (${message}). If you use tauri-plugin-update-flow, register it ` +
              'and grant `update-flow:default` in your capability; until then installing on quit is off.',
          )
        }
        return { plugin: false as const }
      },
    ))
  const warnIgnoredReleaseUrl = () => {
    if (o.releaseUrl) warnReleaseUrl('The Rust plugin decides the release URL; the releaseUrl option is ignored.')
  }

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
      let platform: string
      try {
        platform = await deps.platform()
      } catch (error) {
        // A successful check() already proved the updater works here, so installing in place is the safe guess.
        warnPlatform(
          `Could not read the platform (${messageOf(error)}); assuming the app updates itself. Install ` +
            '@tauri-apps/plugin-os and grant `os:default`, or pass the installKind option.',
        )
        return 'self'
      }
      return o.selfUpdatePlatforms.includes(platform) ? 'self' : 'manual'
    },

    async releaseUrl(version) {
      try {
        if ((await detect()).plugin) {
          warnIgnoredReleaseUrl()
          return (await deps.invoke<string | null>(CMD.releaseUrl, { version })) ?? undefined
        }
        return releaseUrlFrom(o.releaseUrl, version)
      } catch {
        return undefined
      }
    },

    async openRelease(version) {
      if ((await detect()).plugin) {
        warnIgnoredReleaseUrl()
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
