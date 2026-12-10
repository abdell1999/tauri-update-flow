# tauri-plugin-update-flow

Tauri v2 plugin that does what the frontend cannot do for an update flow: decide the install kind, build and open the release page, and hold a real exit until a downloaded update is installed. It is the Rust half of [`tauri-update-flow`](../../packages/tauri-update-flow); the npm package works without it, but then updates are not installed on quit.

No network requests and no telemetry. Desktop only.

## Install

```sh
cargo add tauri-plugin-update-flow
```

```rust
fn main() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_update_flow::Builder::new()
                .release_url_template("https://github.com/you/app/releases/tag/v{version}")
                .build(),
        )
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
```

With the defaults and no release page: `.plugin(tauri_plugin_update_flow::init())`. The app needs nothing in its own `run` callback.

Then grant the permissions in a capability file:

```json
{
  "identifier": "default",
  "windows": ["main"],
  "permissions": ["core:default", "updater:default", "process:default", "update-flow:default"]
}
```

`update-flow:default` allows the six commands below. Use the frontend package to call them.

## Builder

| Method | Default | What it does |
| --- | --- | --- |
| `release_url_template(template)` | none | Release page with `{version}` placeholders. Only strict semver versions (`1.2.3`, `1.2.3-rc.1`) are put into it. |
| `self_update_platforms(platforms)` | `["windows", "linux"]` | OS names (as in `std::env::consts::OS`) where the updater installs by itself; elsewhere the app only offers the release page. |
| `window_label(label)` | `"main"` | Window shown and focused when an exit is held. |
| `build()` | | The plugin to pass to `tauri::Builder::plugin`. |

`Builder::new().build()` is the same as `init()`.

## Commands

Invoked by the frontend as `plugin:update-flow|<name>`.

| Command | Arguments | Returns | What it does |
| --- | --- | --- | --- |
| `install_kind` | | `"self"` or `"manual"` | By the current OS and `self_update_platforms`. The frontend also uses it to detect the plugin. |
| `release_url` | `version` | URL or `null` | `null` without a template or for a version that is not strict semver. |
| `open_release_page` | `version` | | Opens the release page in the system browser. Errors without a template or for an invalid version, so only the configured URL can be opened. |
| `set_pending` | `pending: bool` | | The frontend has (or dropped) a downloaded update that installs on exit. |
| `confirm_exit` | | | The frontend is done: the app exits with the code the held exit had (0 if it had none). |
| `cancel_exit` | | | The user cancelled the quit; the next one asks again. |

## How the exit hold works

Every real exit (a tray "Quit", `app.exit`) passes through the plugin's `ExitRequested` hook.

1. With no pending update the exit goes through.
2. With one pending (`set_pending(true)`), the plugin prevents the exit, shows, unminimizes and focuses the window, and emits `update-flow://quit-requested`. The frontend confirms with the user if it is busy, installs the update, and calls `confirm_exit`, or `cancel_exit` if the user backs out.
3. A second quit while the frontend has not answered goes through, so a hung webview never leaves "Quit" dead.

Two cases are never held: a restart (`relaunch()`, exit code `RESTART_EXIT_CODE`, which has already installed), and an exit when the window with the configured label no longer exists (nobody could answer). Neither uses up the question. The held exit's code is preserved when the exit is confirmed.

## Example and license

[`examples/vue-app`](../../examples/vue-app) uses this crate with the npm package. MIT, by Abdellah (abdell1999).
