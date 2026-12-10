# tauri-update-flow example

A small Tauri v2 + Vue 3 app that uses both halves of the library: the `tauri-update-flow` package (banner, confirmation dialog, check button) and the `tauri-plugin-update-flow` crate (exit gate, release page). It also has a tray icon with "Quit"; closing the window hides it instead of exiting.

## Simulation mode (browser)

No build, no Rust:

```sh
pnpm -C examples/vue-app dev
```

Open <http://localhost:1420/?simulate>. A fake `0.2.0` update appears after half a second; "Update" runs a 3 second fake download and ends in "Restart now". The page is a small fake photo exporter: start an export, then press "Restart now" to see the confirmation dialog for work in progress. Add `&lang=es` for the Spanish labels that ship with the library. `VITE_SIMULATE=1` does the same as `?simulate` without the query string.

## Real end-to-end test (Windows or Linux)

```sh
pnpm -C examples/vue-app e2e
```

The script generates a throwaway signing key in `.keys/` (git-ignored), builds `0.1.0` and `0.2.0`, writes `latest.json` pointing at `0.2.0` and serves everything from `e2e-out/` on `http://localhost:8787`. The first build takes several minutes. At the end it prints the installer to run.

The updater endpoint in `tauri.conf.json` is plain `http://localhost:8787/latest.json` with `dangerousInsecureTransportProtocol`. That is for this example only; never ship it. The `pubkey` committed there is a placeholder: the script passes the real one (and the version) at build time through a config override file, so a plain `tauri build` produces an app that cannot verify updates. The server listens on loopback only.

### Checklist

Install `0.1.0`, keep the script running and open the app.

- [ ] The banner announces `0.2.0` shortly after start.
- [ ] "Skip" hides it; after restarting the app it does not come back for `0.2.0`. (Clear `localStorage` or use a new profile to see it again.)
- [ ] "Update" shows the download with progress and ends in "ready".
- [ ] "Restart now" installs `0.2.0` and the app reopens at `0.2.0`.
- [ ] Start again from `0.1.0`. After downloading choose "Later", then right-click the tray icon and "Quit": the update installs and the app does not reopen.
- [ ] Same, with "Simular trabajo en curso" ticked: "Quit" brings the window back with the confirmation dialog. Cancel keeps the app open and the update pending; accepting installs it.
