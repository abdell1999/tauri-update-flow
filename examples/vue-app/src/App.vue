<script setup lang="ts">
import { UpdateBanner, UpdateCheckButton, UpdateConfirmDialog, es, useUpdateFlow } from 'tauri-update-flow/vue'
import 'tauri-update-flow/vue/style.css'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const flow = useUpdateFlow()
const params = new URLSearchParams(location.search)
const simulating = params.has('simulate') || import.meta.env.VITE_SIMULATE === '1'
// ?lang=es shows the Spanish labels that ship with the library.
const spanish = params.get('lang') === 'es'
const labels = spanish ? es : undefined

const text = spanish
  ? {
      app: 'Exportador de fotos',
      library: 'Biblioteca',
      exports: 'Exportaciones',
      settings: 'Ajustes',
      lead: 'Mientras una exportación está en marcha, la app pide confirmación antes de reiniciar o salir.',
      start: 'Exportar «Viaje a Lisboa»',
      cancel: 'Cancelar la exportación',
      running: (n: number, total: number) => `Exportando ${n} de ${total} fotos`,
      done: (total: number) => `${total} fotos exportadas`,
      mode: simulating
        ? 'Modo simulación: la versión 0.2.0 es falsa y la descarga dura 3 segundos.'
        : 'Busca la versión nueva en http://localhost:8787/latest.json.',
    }
  : {
      app: 'Photo Exporter',
      library: 'Library',
      exports: 'Exports',
      settings: 'Settings',
      lead: 'While an export is running, the app asks before restarting or quitting.',
      start: 'Export “Lisbon trip”',
      cancel: 'Cancel export',
      running: (n: number, total: number) => `Exporting ${n} of ${total} photos`,
      done: (total: number) => `${total} photos exported`,
      mode: simulating
        ? 'Simulation mode: version 0.2.0 is fake and the download takes 3 seconds.'
        : 'Checks http://localhost:8787/latest.json for a new version.',
    }

type Job = { name: string; photos: number; progress: number }
const finished = ref<Job[]>([
  { name: spanish ? 'Cumpleaños de Ana' : 'Ana’s birthday', photos: 86, progress: 1 },
  { name: spanish ? 'Escaneos de 1998' : '1998 scans', photos: 212, progress: 1 },
])
const current = ref<Job | null>(null)
let timer: ReturnType<typeof setInterval> | undefined

/** A fake long-running job, so the busy confirmation has something real to protect. */
function startExport() {
  current.value = { name: spanish ? 'Viaje a Lisboa' : 'Lisbon trip', photos: 340, progress: 0 }
  timer = setInterval(() => {
    if (!current.value) return
    current.value.progress = Math.min(1, current.value.progress + 0.01)
    if (current.value.progress >= 1) stopExport(true)
  }, 400)
}

function stopExport(keep = false) {
  clearInterval(timer)
  if (keep && current.value) finished.value.unshift({ ...current.value })
  current.value = null
}

onBeforeUnmount(() => clearInterval(timer))

const busy = computed(() => current.value !== null)
watch(busy, (value) => flow.configure({ isBusy: () => value }), { immediate: true })
</script>

<template>
  <div class="window" :lang="spanish ? 'es' : 'en'">
    <!-- Stands in for the window title bar in a plain browser; Tauri draws the real one. -->
    <header v-if="simulating" class="titlebar">
      <span class="titlebar__icon" aria-hidden="true" />
      <span>{{ text.app }}</span>
      <span class="titlebar__version">0.1.0</span>
    </header>

    <div class="banner-slot">
      <UpdateBanner :labels="labels" />
    </div>

    <div class="body">
      <nav class="sidebar">
        <a>{{ text.library }}</a>
        <a aria-current="page">{{ text.exports }}</a>
        <a>{{ text.settings }}</a>
        <div class="sidebar__foot">
          <UpdateCheckButton :labels="labels" />
        </div>
      </nav>

      <main class="main">
        <h1>{{ text.exports }}</h1>
        <p class="lead">{{ text.lead }}</p>

        <button v-if="!busy" type="button" class="primary" @click="startExport">{{ text.start }}</button>
        <button v-else type="button" @click="stopExport()">{{ text.cancel }}</button>

        <ul class="jobs">
          <li v-if="current" class="job">
            <span class="job__name">{{ current.name }}</span>
            <span class="job__meta">{{ text.running(Math.round(current.progress * current.photos), current.photos) }}</span>
            <span class="job__bar"><span :style="{ width: `${current.progress * 100}%` }" /></span>
          </li>
          <li v-for="job in finished" :key="job.name" class="job">
            <span class="job__name">{{ job.name }}</span>
            <span class="job__meta">{{ text.done(job.photos) }}</span>
          </li>
        </ul>

        <p class="mode">{{ text.mode }}</p>
      </main>
    </div>

    <UpdateConfirmDialog :labels="labels" />
  </div>
</template>

<style>
:root {
  --chrome: #eef1f4;
  --surface: #ffffff;
  --ink: #1b2430;
  --muted: #5b6675;
  --line: #d8dee6;
  --accent: #0b7285;
  --new: #ffc131;

  /* The library's banner and dialog, themed with its own variables. */
  --tuf-bg: #fff8e6;
  --tuf-fg: var(--ink);
  --tuf-border: #f2d48a;
  --tuf-accent: var(--accent);
  --tuf-radius: 6px;
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  height: 100%;
  background: var(--chrome);
  color: var(--ink);
  font: 14px/1.45 'Segoe UI', system-ui, -apple-system, sans-serif;
}

#app,
.window {
  height: 100%;
}

.window {
  display: flex;
  flex-direction: column;
}

.titlebar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 14px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}

.titlebar__icon {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  background: linear-gradient(135deg, var(--accent), #24c8db);
}

.titlebar__version {
  margin-left: auto;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.banner-slot:has(.tuf-banner) {
  padding: 10px 14px 0;
}

.banner-slot .tuf-banner {
  flex-flow: row wrap;
  align-items: center;
  justify-content: space-between;
  border-left: 4px solid var(--new);
}

.banner-slot .tuf-banner:has(.tuf-banner__progress) {
  flex-direction: column;
  align-items: stretch;
}

.tuf-banner__title {
  font-weight: 600;
}

.tuf-dialog {
  --tuf-bg: var(--surface);
  --tuf-border: var(--line);
  border-top: 4px solid var(--new);
}

.body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.sidebar {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 190px;
  padding: 14px 10px;
}

.sidebar a {
  padding: 6px 10px;
  border-radius: 6px;
  color: var(--muted);
}

.sidebar a[aria-current] {
  background: var(--surface);
  color: var(--ink);
  font-weight: 600;
}

.sidebar__foot {
  margin-top: auto;
}

.main {
  flex: 1;
  margin: 14px 14px 14px 0;
  padding: 22px 26px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}

h1 {
  margin: 0 0 4px;
  font-size: 20px;
  font-weight: 600;
}

.lead {
  max-width: 60ch;
  margin: 0 0 18px;
  color: var(--muted);
}

.main button,
.tuf-check {
  padding: 6px 14px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  cursor: pointer;
}

.tuf-check {
  width: 100%;
}

.main button.primary {
  border-color: var(--accent);
  background: var(--accent);
  color: #fff;
}

button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.jobs {
  margin: 18px 0 0;
  padding: 0;
  list-style: none;
}

.job {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 12px;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}

.job__name {
  font-weight: 600;
}

.job__meta {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.job__bar {
  grid-column: 1 / -1;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--line);
}

.job__bar span {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.3s ease-out;
}

.mode {
  margin: 24px 0 0;
  color: var(--muted);
  font-size: 12px;
}

@media (max-width: 560px) {
  .sidebar {
    display: none;
  }
  .main {
    margin-left: 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .job__bar span {
    transition: none;
  }
}
</style>
