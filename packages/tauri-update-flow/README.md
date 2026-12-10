# tauri-update-flow

The update flow of a Tauri v2 desktop app, solved once. A small framework-free core, optional Vue components and a Nuxt module, built on `@tauri-apps/plugin-updater`.

It handles:

- A check shortly after startup (delay configurable), optional quiet periodic checks, and a manual "Check now" for settings.
- A banner state machine: `available`, `downloading` (with progress, or indeterminate when the size is unknown), `ready`, `installing`, `error`.
- Skipping a version: only that exact version is hidden, a newer one is offered again, and a manual check always shows what it finds.
- "Later" after a download: the banner hides and the update installs when the app quits.
- A confirmation before a restart or quit when your app is busy (`isBusy`).
- Installing on quit, including quits from a tray menu or `app.exit` (needs the [Rust plugin](../../crates/tauri-plugin-update-flow)). Closing the last window is not such a quit: by then no window is left to install from. Apps without a tray, which end by closing their window, turn on `installOnClose` instead.
- Installing when the window closes, for apps without a tray (`installOnClose`). It works with or without the Rust plugin.
- Platforms that cannot self-update: instead of "Update" the user gets "Download", which opens the release page.
- Safe everywhere: on the server, in a plain browser and in `dev` the flow stays `idle` and no Tauri module is imported. There is no network request apart from the one `check()` makes, and no telemetry.

It does not generate `latest.json`, sign bundles or host updates. For that, see [`@pixpilot/tauri-updater-manifest`](https://www.npmjs.com/package/@pixpilot/tauri-updater-manifest) and [`tauri-updater-backend`](https://www.npmjs.com/package/tauri-updater-backend).

## Install

```sh
npm install tauri-update-flow @tauri-apps/api @tauri-apps/plugin-updater @tauri-apps/plugin-process
```

Optional peers: `@tauri-apps/plugin-os` (platform detection without the Rust plugin), `@tauri-apps/plugin-opener` (open the release page without the Rust plugin), `vue` ^3.4 and `nuxt` ^3 or ^4 for the adapters. Tauri modules are loaded with dynamic `import()` only when used.

Configure the updater itself (`plugins.updater` with `endpoints` and `pubkey` in `tauri.conf.json`, and the `updater:default` and `process:default` capabilities) as described in the Tauri docs. For the Rust plugin, see its [README](../../crates/tauri-plugin-update-flow).

## Plain JS

```ts
import { createUpdateFlow } from 'tauri-update-flow'

const flow = createUpdateFlow({
  releaseUrl: 'https://github.com/you/app/releases/tag/v{version}',
  isBusy: () => transfers.running,
})

flow.state.subscribe((state) => render(state))
const stop = flow.start() // delayed check, interval, install on quit

// later
await flow.download() // also "retry" after a failed download
await flow.restart() // asks first when isBusy() is true
```

`flow.state` and `flow.bannerState` are stores with `getState()` and `subscribe(listener)`, which returns an unsubscribe function. `bannerState` is `state`, except `idle` while a downloaded update is hidden after "Later". `flow.confirm` holds `{ reason: 'restart' | 'quit' } | null`; show your dialog while it is set and call `flow.answerConfirm(true | false)`.

Actions: `checkNow({ manual })`, `checkFromSettings()` (returns `{ kind: 'upToDate' | 'found' | 'error' }`), `download()`, `restart()`, `later()`, `restartLater()`, `skip()`, `openRelease()`, `configure(patch)`, `start()` (returns a cleanup) and `dispose()`. `flow.supported` is `false` outside an installed Tauri app.

## Vue

```ts
import { createApp } from 'vue'
import { createUpdateFlowPlugin } from 'tauri-update-flow/vue'
import 'tauri-update-flow/vue/style.css' // optional

createApp(App)
  .use(createUpdateFlowPlugin({ releaseUrl: 'https://github.com/you/app/releases/tag/v{version}' }))
  .mount('#app')
```

The plugin creates one flow, provides it, starts it (unless `autoStart: false`) and disposes it when the app unmounts. It accepts every option below plus `autoStart`.

```vue
<script setup lang="ts">
import { UpdateBanner, UpdateConfirmDialog, UpdateCheckButton, useUpdateFlow } from 'tauri-update-flow/vue'

const update = useUpdateFlow() // same actions as the core, refs instead of stores
</script>

<template>
  <UpdateBanner />
  <UpdateConfirmDialog />
  <UpdateCheckButton @result="(r) => console.log(r.kind)" />
</template>
```

`useUpdateFlow()` returns the core flow with `state`, `bannerState` and `confirm` as read-only refs, plus `flow` (the framework-free flow). It throws if the plugin is not installed.

## Nuxt

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['tauri-update-flow/nuxt'],
  updateFlow: {
    releaseUrl: 'https://github.com/you/app/releases/tag/v{version}',
    css: true,
  },
})
```

The module adds a client-only plugin, auto-imports `useUpdateFlow` and registers `UpdateBanner`, `UpdateConfirmDialog` and `UpdateCheckButton` as client-only components. Call `useUpdateFlow()` on the client only: on the server it throws.

Only values that survive `runtimeConfig` can go in `nuxt.config`: `checkOnStartup` (boolean), `startupDelayMs`, `intervalMs`, `releaseUrl` (string template), `selfUpdatePlatforms`, `installKind` (`'self' | 'manual'`), `installOnClose`, `autoStart` (default `true`) and `css` (default `false`, adds `tauri-update-flow/vue/style.css`). Options that are functions go through `configure` from your own client plugin:

```ts
// plugins/update-flow.client.ts
export default defineNuxtPlugin(() => {
  const update = useUpdateFlow()
  update.configure({
    isBusy: () => useTransfers().running,
    checkOnStartup: () => useSettings().autoUpdate,
    skippedVersion: myStore, // { get(): string | null; set(v: string): void }
  })
})
```

`configure` accepts `checkOnStartup`, `isBusy` and `skippedVersion`; they are read at the moment they are needed, so the order relative to `start()` does not matter.

## Options

Passed to `createUpdateFlow` and `createUpdateFlowPlugin`.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `checkOnStartup` | `boolean \| () => boolean` | `true` | Read again when the startup timer fires. |
| `startupDelayMs` | `number` | `5000` | Delay of the startup check. |
| `intervalMs` | `number` | off | Quiet periodic checks; they only run while the state is `idle`. |
| `installOnClose` | `boolean` | `false` | For apps that end by closing their window. After "Later", closing the window (title bar, Alt+F4, taskbar) installs the update without reopening the app, asking first when `isBusy` says so. Needs `@tauri-apps/api/window` and the `core:window:allow-destroy` permission. Leave it off when closing the window only hides it to a tray. |
| `skippedVersion` | `{ get(): string \| null; set(v: string): void }` | `localStorage` key `tauri-update-flow:skipped` | If storage throws, the version is offered again next launch. |
| `isBusy` | `() => boolean \| Promise<boolean>` | none | Work a restart or quit would cut short. When `true` the flow asks first. A throwing `isBusy` counts as busy. |
| `releaseUrl` | `string \| (version) => string` | none | Template with `{version}`. Ignored when the Rust plugin is present (it decides the URL; a console warning says so once). Only strict semver versions (`1.2.3`, `1.2.3-rc.1`) produce a URL. |
| `installKind` | `'self' \| 'manual'` or `() => Promise<...>` | detected | Force it. Otherwise the Rust plugin answers, and without it `@tauri-apps/plugin-os` decides; if that lookup fails, `'self'` (with a console warning). |
| `selfUpdatePlatforms` | `string[]` | `['windows', 'linux']` | Only used without the Rust plugin. |
| `deps` | `Partial<FlowDeps>` | the official Tauri modules | Replace `check`, `relaunch`, `invoke`, `listen`, `platform`, `openUrl`, `onCloseRequested`, `destroyWindow`, for tests or simulation. |
| `dev` | `boolean` | `import.meta.env.DEV` | In dev the flow is unsupported. Pass `false` to run it anyway. |

## Where it runs

The flow is supported only in a packaged desktop Tauri app. In dev (`import.meta.env.DEV`), in a plain browser, during SSR and on Tauri mobile (Android and iOS, told apart by the user agent so `@tauri-apps/plugin-os` is not loaded for it) `flow.supported` is `false`: the state stays `idle`, `start()` does nothing, no Tauri module is loaded, and `checkFromSettings()` resolves `{ kind: 'error', message: 'Updates are only available in the packaged app.' }`. `UpdateCheckButton` shows the `unsupported` label in that case. On mobile the app stores handle updates.

`start()` is idempotent: calling it again while it runs returns the same cleanup function.

## States

`flow.state` is a discriminated union on `kind`:

| `kind` | Extra fields | Meaning |
| --- | --- | --- |
| `idle` | | Nothing to show. |
| `checking` | | A check is running. |
| `upToDate` | | A manual check found nothing. |
| `available` | `info`, `installKind` | A newer version exists. |
| `downloading` | `info`, `received`, `total` (`null` if unknown) | Download in progress. |
| `ready` | `info` | Downloaded; installs on restart or on quit. |
| `installing` | `info` | The installer is running. |
| `error` | `message`, `info?` | A manual check or a download failed. A startup check never shows errors. |

`info` is `{ version, currentVersion, date?, notes?, releaseUrl? }`. `releaseUrl` is empty when no template is set or the version is not strict semver; in that case "What's new" and "Download" are not shown.

## Components

All three take a `labels` prop (a partial `Labels` object merged over English) and render plain elements with `tuf-` classes and no inline styling beyond the progress width.

**`UpdateBanner`**: renders nothing without an update. Root: `div.tuf-banner[data-update-banner][data-state="<kind>"]` with `role="alert"` on errors and `role="status"` otherwise. Parts: `.tuf-banner__title`, `.tuf-banner__progress` (`role="progressbar"`, `aria-valuenow` omitted when the size is unknown) with `.tuf-banner__bar` (`--indeterminate` when unknown), `.tuf-banner__actions` with `button.tuf-button` (`--primary`) and a `data-action` of `notes`, `later`, `skip`, `update`, `download`, `restartLater`, `restart` or `retry`.

Slots, all receiving `{ state, info, percent, actions }` (`actions`: `update`, `retry`, `later`, `skip`, `restart`, `restartLater`, `openRelease`):

- `default` replaces everything, including the root element.
- A slot named after a state (`available`, `downloading`, `ready`, `installing`, `error`) replaces the content inside the root and keeps it.

**`UpdateConfirmDialog`**: a native `<dialog class="tuf-dialog">` opened with `showModal()` while `confirm` is set. Escape or the Cancel button answers `false`, Continue answers `true`; focus starts on Cancel. Buttons have `data-action="cancel"` and `"continue"`. The default slot receives `{ reason, answer }` and replaces the content.

**`UpdateCheckButton`**: `button.tuf-check` plus `span.tuf-check__result` (`role="status"`) with "You're up to date", the error, or the `unsupported` label outside the packaged app. Attributes you pass go to the button. It emits `result` with the `checkFromSettings()` outcome. A found update shows in the banner.

## Labels and locales

```ts
import { en, es, formatLabel } from 'tauri-update-flow/locales'

<UpdateBanner :labels="es" />
<UpdateBanner :labels="{ ...es, install: 'Instalar ahora' }" />
```

`en` is the default; `es` is included. `Labels` has these keys: `available`, `notes`, `later`, `skip`, `install`, `download`, `downloading`, `downloadingUnknown`, `ready`, `restartNow`, `restartLater`, `installing`, `error`, `retry`, `checkNow`, `checking`, `upToDate`, `checkFailed`, `confirmRestartTitle`, `confirmQuitTitle`, `confirmBody`, `confirmContinue`, `confirmCancel`, `unsupported`. Keys set to `undefined` keep the English text. Placeholders: `{version}` and `{current}` in `available`, `{percent}` in `downloading`, `{message}` in `error` and `checkFailed`. `formatLabel(label, vars)` replaces the placeholders whose name is in `vars` and leaves the rest as written. `en`, `es`, `formatLabel` and `Labels` are also exported from `tauri-update-flow/vue`.

## Styling

Nothing is styled unless you import `tauri-update-flow/vue/style.css`, a neutral light and dark theme. Override these custom properties on `:root`, any ancestor, or on `.tuf-banner` and `.tuf-dialog`:

| Property | Used for | Light default |
| --- | --- | --- |
| `--tuf-bg` | Background | `#fff` |
| `--tuf-fg` | Text | `#1c1c1f` |
| `--tuf-border` | Borders, progress track | `#d4d4d8` |
| `--tuf-accent` | Primary button, progress bar, focus ring | `#2563eb` |
| `--tuf-radius` | Corner radius | `8px` |

The light defaults are `var()` fallbacks and the dark ones (applied with `prefers-color-scheme: dark`) sit under `:where(:root)`, so your own declarations always win. Or skip the CSS and style the `tuf-` classes and `data-state` attribute yourself.

## Without the Rust plugin

Everything works except:

- No installing on quit: an update downloaded and left on "Later" is not installed when the app exits. The user installs it with "Restart now". `installOnClose` still works.
- The release URL comes from the `releaseUrl` option, and opening it needs `@tauri-apps/plugin-opener`.
- The install kind comes from the `installKind` option or from `@tauri-apps/plugin-os` (with the `os:default` capability) and `selfUpdatePlatforms`. If the platform lookup fails, the flow warns once in the console and assumes `'self'`: the check that found the update already proved the updater works on this machine.

The flow detects the plugin by calling its `install_kind` command, so no configuration is needed on either side. When that call is refused for a reason other than "plugin not found" (typically the capability lacks `update-flow:default`), the flow warns once in the console and carries on without the plugin. Release builds of Tauri answer "not allowed by ACL" both for a missing plugin and for a missing permission, so apps without the plugin may see that warning too; it is harmless.

## Advanced / low-level API

The root entry also exports the pieces `createUpdateFlow` is built from, for apps that want their own wiring. They are stable but less convenient:

- `createUpdater(deps: UpdaterDeps)`: the check, download and install state machine over `tauri-plugin-updater`.
- `createInstallOnExit(deps)`: arms installing on quit when an update is ready and answers the Rust plugin's quit event.
- `createInstallOnClose(deps)`: while an update is ready, stops the window close, installs and then destroys the window.
- `createTauriBridge(deps, options)`: talks to the Rust plugin, detects it, and falls back to plugin-os and the `releaseUrl` option.
- `CMD` and `QUIT_EVENT`: the Rust plugin's command names and event.
- `defaultDeps()`, `isSupported()`, `localStorageSkipped()`, `createStore()` and the version helpers.

## Example and license

[`examples/vue-app`](../../examples/vue-app) uses both pieces. MIT, by Abdellah (abdell1999).
