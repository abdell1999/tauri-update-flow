const COMMANDS: &[&str] = &[
    "install_kind",
    "release_url",
    "open_release_page",
    "set_pending",
    "confirm_exit",
    "cancel_exit",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
