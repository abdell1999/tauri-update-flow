import { createUpdateFlowPlugin } from 'tauri-update-flow/vue'
import { createApp } from 'vue'
import App from './App.vue'
import { simulationDeps } from './simulation'

const simulate = new URLSearchParams(location.search).has('simulate') || import.meta.env.VITE_SIMULATE === '1'

if (simulate) {
  // The flow only runs inside Tauri; this marker lets it start in a plain browser.
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ ??= {}
}

const app = createApp(App)
app.use(
  createUpdateFlowPlugin(
    simulate
      ? { deps: simulationDeps(), dev: false, startupDelayMs: 500 }
      : { startupDelayMs: 2000 },
  ),
)
app.mount('#app')
