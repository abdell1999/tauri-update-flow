<script setup lang="ts">
import { UpdateBanner, UpdateCheckButton, UpdateConfirmDialog, useUpdateFlow } from 'tauri-update-flow/vue'
import 'tauri-update-flow/vue/style.css'
import { ref, watch } from 'vue'

const flow = useUpdateFlow()
const busy = ref(false)
const simulating = new URLSearchParams(location.search).has('simulate') || import.meta.env.VITE_SIMULATE === '1'

watch(busy, (value) => flow.configure({ isBusy: () => value }), { immediate: true })
</script>

<template>
  <main class="page">
    <UpdateBanner />
    <h1>tauri-update-flow example</h1>
    <p v-if="simulating">Simulation mode: a fake 0.2.0 update appears after half a second.</p>
    <p v-else>Real mode: checks <code>http://localhost:8787/latest.json</code>.</p>
    <label class="busy">
      <input v-model="busy" type="checkbox" />
      Simular trabajo en curso
    </label>
    <UpdateCheckButton />
    <UpdateConfirmDialog />
  </main>
</template>

<style>
.page {
  font-family: system-ui, sans-serif;
  max-width: 560px;
  margin: 2rem auto;
  padding: 0 1rem;
}
.busy {
  display: block;
  margin: 1rem 0;
}
</style>
