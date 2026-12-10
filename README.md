# tauri-update-flow

The update flow of a Tauri v2 desktop app, solved once: check, notify, download with progress, install on restart or on quit, skip a version, open the release page.

Two pieces with the same name:

| Piece | What it is | Docs |
| --- | --- | --- |
| [`tauri-update-flow`](packages/tauri-update-flow) | npm package: framework-free core, Vue components and a Nuxt module | [README](packages/tauri-update-flow/README.md) |
| [`tauri-plugin-update-flow`](crates/tauri-plugin-update-flow) | Rust crate: Tauri plugin for the release page and for holding a real exit until the update is installed | [README](crates/tauri-plugin-update-flow/README.md) |

The npm package works without the Rust plugin; the plugin adds installing on quit and a release URL the frontend cannot tamper with.

A working app that uses both is in [`examples/vue-app`](examples/vue-app) (see its [README](examples/vue-app/README.md) for the browser simulation and the real end-to-end test).

## Development

```sh
pnpm install
pnpm -C packages/tauri-update-flow test
cargo test -p tauri-plugin-update-flow
```

## License

MIT, by Abdellah (abdell1999).
