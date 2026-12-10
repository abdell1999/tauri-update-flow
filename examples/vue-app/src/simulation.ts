import type { FlowDeps } from 'tauri-update-flow'

const SIMULATED_VERSION = '0.2.0'
const RELEASE_URL = 'https://github.com/abdell1999/tauri-update-flow/releases/tag/v{version}'
const DOWNLOAD_MS = 3000
const CHUNKS = 15
const TOTAL_BYTES = 15_000_000

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** A fake Rust plugin: answers the `plugin:update-flow|…` commands the way the crate does. */
function simulatedInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  switch (cmd) {
    case 'plugin:update-flow|install_kind':
      return Promise.resolve('self' as T)
    case 'plugin:update-flow|release_url':
      return Promise.resolve(RELEASE_URL.replace('{version}', String(args?.version)) as T)
    case 'plugin:update-flow|set_pending':
    case 'plugin:update-flow|confirm_exit':
    case 'plugin:update-flow|cancel_exit':
    case 'plugin:update-flow|open_release_page':
      return Promise.resolve(undefined as T)
    default:
      return Promise.reject(new Error(`unknown command ${cmd}`))
  }
}

/** Dependencies for trying the flow in a plain browser: a fake 0.2.0 update that "downloads" for about 3 s. */
export function simulationDeps(): Partial<FlowDeps> {
  return {
    check: async () => ({
      version: SIMULATED_VERSION,
      currentVersion: '0.1.0',
      date: '2026-12-10T00:00:00Z',
      body: 'Simulated release notes.',
      async download(onEvent) {
        onEvent?.({ event: 'Started', data: { contentLength: TOTAL_BYTES } })
        for (let i = 0; i < CHUNKS; i++) {
          await wait(DOWNLOAD_MS / CHUNKS)
          onEvent?.({ event: 'Progress', data: { chunkLength: TOTAL_BYTES / CHUNKS } })
        }
        onEvent?.({ event: 'Finished' })
      },
      async install() {},
    }),
    relaunch: async () => {},
    invoke: simulatedInvoke,
    listen: async () => () => {},
    platform: async () => 'windows',
    openUrl: async (url) => {
      window.open(url, '_blank', 'noopener')
    },
  }
}
