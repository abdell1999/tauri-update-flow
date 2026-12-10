//! Tauri v2 plugin for the update flow of desktop apps: install kind, release
//! page and the exit gate that installs a downloaded update when the app quits.
//!
//! ```no_run
//! let app = tauri::Builder::default().plugin(
//!     tauri_plugin_update_flow::Builder::new()
//!         .release_url_template("https://github.com/o/r/releases/tag/v{version}")
//!         .build(),
//! );
//! # drop(app);
//! ```
//!
//! Without a release page, `.plugin(tauri_plugin_update_flow::init())`.

mod commands;
mod config;
mod gate;
mod version;

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Emitter, Manager, RunEvent, Runtime};

use config::Config;
use gate::ExitGate;

/// Emitted to the frontend when an exit is held for a downloaded update.
pub const QUIT_EVENT: &str = "update-flow://quit-requested";

/// Configures the plugin. Defaults: Windows and Linux install updates
/// themselves, the held exit brings back the `main` window, no release page.
#[derive(Debug, Default)]
pub struct Builder {
    config: Config,
}

impl Builder {
    /// Default settings: self-update on Windows and Linux, window `main`, no
    /// release page.
    pub fn new() -> Self {
        Self::default()
    }

    /// Release page with `{version}` placeholders, e.g.
    /// `https://github.com/o/r/releases/tag/v{version}`. Only strict semver
    /// versions (`1.2.3`, `1.2.3-rc.1`) are put into it.
    pub fn release_url_template(mut self, template: impl Into<String>) -> Self {
        self.config.release_url_template = Some(template.into());
        self
    }

    /// OS names (as in `std::env::consts::OS`) where the updater installs by
    /// itself; elsewhere the app only offers the release page.
    pub fn self_update_platforms<I, S>(mut self, platforms: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.self_update_platforms = platforms.into_iter().map(Into::into).collect();
        self
    }

    /// Window shown and focused when an exit is held for the update.
    pub fn window_label(mut self, label: impl Into<String>) -> Self {
        self.config.window_label = label.into();
        self
    }

    /// The plugin to pass to `tauri::Builder::plugin`. It registers the
    /// commands and holds real exits while an update is pending.
    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        let config = self.config;
        tauri::plugin::Builder::new("update-flow")
            .invoke_handler(tauri::generate_handler![
                commands::install_kind,
                commands::release_url,
                commands::open_release_page,
                commands::set_pending,
                commands::confirm_exit,
                commands::cancel_exit,
            ])
            .setup(move |app, _api| {
                app.manage(ExitGate::default());
                app.manage(config);
                Ok(())
            })
            .on_event(|app, event| {
                // Every real exit (a tray "Quit" item, `app.exit`) passes here, so the
                // app needs nothing in its own `run`.
                if let RunEvent::ExitRequested { code, api, .. } = event {
                    if hold_exit_for_update(app, *code) {
                        api.prevent_exit();
                    }
                }
            })
            .build()
    }
}

/// The plugin with the default settings (`Builder::new().build()`).
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new().build()
}

/// Holds the exit when the frontend has a downloaded update to install and its
/// window still exists: brings the window back and emits `QUIT_EVENT`. Returns
/// true when the exit is held.
fn hold_exit_for_update<R: Runtime>(app: &AppHandle<R>, code: Option<i32>) -> bool {
    let (Some(gate), Some(config)) = (app.try_state::<ExitGate>(), app.try_state::<Config>()) else {
        return false;
    };
    let window = app.get_webview_window(&config.window_label);
    if !gate::hold_exit(&gate, code, window.is_some()) {
        return false;
    }
    if let Some(window) = window {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit(QUIT_EVENT, ());
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builder_por_defecto() {
        let b = Builder::new();
        assert_eq!(b.config.self_update_platforms, vec!["windows", "linux"]);
        assert_eq!(b.config.window_label, "main");
        assert_eq!(b.config.release_url_template, None);
    }

    #[test]
    fn builder_configurado() {
        let b = Builder::new()
            .release_url_template("https://example.com/releases/tag/v{version}")
            .self_update_platforms(["windows", "linux", "macos"])
            .window_label("principal");
        assert_eq!(
            b.config.release_url_template.as_deref(),
            Some("https://example.com/releases/tag/v{version}")
        );
        assert_eq!(b.config.self_update_platforms, vec!["windows", "linux", "macos"]);
        assert_eq!(b.config.window_label, "principal");
    }

    #[test]
    fn the_quit_event_matches_the_ts_side() {
        assert_eq!(QUIT_EVENT, "update-flow://quit-requested");
    }
}
