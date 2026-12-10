//! What the app sets through `Builder`, managed as state for the commands and the exit hook.

/// Plugin settings. Defaults match the apps this replaces: Windows and Linux
/// install updates themselves, the window to bring back is `main`, and there is
/// no release page until the app gives a template.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Config {
    /// Release page with `{version}` placeholders, e.g.
    /// `https://github.com/o/r/releases/tag/v{version}`.
    pub(crate) release_url_template: Option<String>,
    /// OS names (`std::env::consts::OS`) where the updater installs by itself.
    pub(crate) self_update_platforms: Vec<String>,
    /// Window shown and focused when an exit is held for the update.
    pub(crate) window_label: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            release_url_template: None,
            self_update_platforms: vec!["windows".to_string(), "linux".to_string()],
            window_label: "main".to_string(),
        }
    }
}
