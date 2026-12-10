import type { Update } from '@tauri-apps/plugin-updater'

export type UpdateInfo = {
  version: string
  currentVersion: string
  /** From latest.json, when present. */
  date?: string
  /** The plugin's `body` field. */
  notes?: string
  /** Set when a release URL template is configured. */
  releaseUrl?: string
}

export type InstallKind = 'self' | 'manual'

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'upToDate' }
  | { kind: 'available'; info: UpdateInfo; installKind: InstallKind }
  | { kind: 'downloading'; info: UpdateInfo; received: number; total: number | null }
  /** Downloaded; installing is still pending. */
  | { kind: 'ready'; info: UpdateInfo }
  /** The installer is running; on Windows the process exits before this ends. */
  | { kind: 'installing'; info: UpdateInfo }
  | { kind: 'error'; message: string; info?: UpdateInfo }

export type PluginUpdate = Pick<Update, 'version' | 'currentVersion' | 'date' | 'body' | 'download' | 'install'>

export type SkippedVersionStore = { get(): string | null; set(version: string): void }

export type UpdaterDeps = {
  check(): Promise<PluginUpdate | null>
  relaunch(): Promise<void>
  installKind(): Promise<InstallKind>
  skipped: SkippedVersionStore
  releaseUrl(version: string): Promise<string | undefined>
}
