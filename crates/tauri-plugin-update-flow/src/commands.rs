//! The commands the TS bridge invokes as `plugin:update-flow|<name>`.

use tauri::{AppHandle, Runtime, State};

use crate::config::Config;
use crate::gate::ExitGate;
use crate::version;

fn install_kind_for(config: &Config, os: &str) -> &'static str {
    version::install_kind(os, &config.self_update_platforms)
}

/// The only URL `open_release_page` may open: the configured template with a
/// strict semver version.
fn release_page_url(config: &Config, version: &str) -> Result<String, String> {
    let template = config
        .release_url_template
        .as_deref()
        .ok_or_else(|| "no release page configured".to_string())?;
    version::release_url(Some(template), version).ok_or_else(|| "invalid version".to_string())
}

/// Opens `url` with the system handler, as the apps' `updater.rs` did.
fn open_with_system(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", url]);
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };
    command.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// `"self"` or `"manual"` for this OS.
#[tauri::command]
pub(crate) fn install_kind(config: State<'_, Config>) -> String {
    install_kind_for(&config, std::env::consts::OS).to_string()
}

/// The release page of `version`, or `None` (`null` in JS) without a template
/// or for a version that is not strict semver.
#[tauri::command]
pub(crate) fn release_url(config: State<'_, Config>, version: String) -> Option<String> {
    version::release_url(config.release_url_template.as_deref(), &version)
}

/// Opens the release page of `version` in the system browser.
#[tauri::command]
pub(crate) fn open_release_page(config: State<'_, Config>, version: String) -> Result<(), String> {
    open_with_system(&release_page_url(&config, &version)?)
}

/// The frontend holds (or dropped) a downloaded update that installs on exit.
#[tauri::command]
pub(crate) fn set_pending(gate: State<'_, ExitGate>, pending: bool) {
    gate.set_pending(pending);
}

/// The frontend is done with the held exit: let the app quit with the code
/// that exit had (0 when it had none).
#[tauri::command]
pub(crate) fn confirm_exit<R: Runtime>(app: AppHandle<R>, gate: State<'_, ExitGate>) {
    app.exit(gate.confirm());
}

/// The user cancelled the exit; the next one asks again.
#[tauri::command]
pub(crate) fn cancel_exit(gate: State<'_, ExitGate>) {
    gate.cancel();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;

    fn config(template: Option<&str>) -> Config {
        Config {
            release_url_template: template.map(str::to_string),
            ..Config::default()
        }
    }

    #[test]
    fn release_page_url_for_a_strict_version() {
        let c = config(Some("https://example.com/releases/tag/v{version}"));
        assert_eq!(
            release_page_url(&c, "1.2.3").as_deref(),
            Ok("https://example.com/releases/tag/v1.2.3")
        );
    }

    #[test]
    fn release_page_url_rejects_a_loose_version() {
        let c = config(Some("https://example.com/releases/tag/v{version}"));
        assert_eq!(release_page_url(&c, "1.2.3 & calc"), Err("invalid version".to_string()));
    }

    #[test]
    fn release_page_url_without_template_is_an_error() {
        assert_eq!(
            release_page_url(&config(None), "1.2.3"),
            Err("no release page configured".to_string())
        );
    }

    #[test]
    fn install_kind_follows_the_configured_platforms() {
        let c = Config {
            self_update_platforms: vec!["macos".to_string()],
            ..Config::default()
        };
        assert_eq!(install_kind_for(&c, "macos"), "self");
        assert_eq!(install_kind_for(&c, "windows"), "manual");
    }
}
