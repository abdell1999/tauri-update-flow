//! Exit gate: lets a downloaded update install when the app really quits.

use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ExitDecision {
    /// Let the app exit now.
    Allow,
    /// Hold the exit and ask the frontend to install the pending update first.
    AskFrontend,
}

/// Decides whether a real exit (tray «Salir», `app.exit`) waits for the
/// frontend to install a downloaded update.
#[derive(Default)]
pub struct ExitGate {
    pending: AtomicBool,
    asked: AtomicBool,
    confirmed: AtomicBool,
    /// Whether the held exit came with a code, and that code.
    held_has_code: AtomicBool,
    held_code: AtomicI32,
}

impl ExitGate {
    /// The frontend holds a downloaded update that should install on exit.
    pub fn set_pending(&self, pending: bool) {
        self.pending.store(pending, Ordering::SeqCst);
        if !pending {
            self.asked.store(false, Ordering::SeqCst);
        }
    }

    /// Called for every exit request. A second request while the frontend has
    /// not answered lets the app exit, so a hung webview never leaves «Salir» dead.
    pub(crate) fn request(&self) -> ExitDecision {
        if self.confirmed.load(Ordering::SeqCst) || !self.pending.load(Ordering::SeqCst) {
            return ExitDecision::Allow;
        }
        if self.asked.swap(true, Ordering::SeqCst) {
            ExitDecision::Allow
        } else {
            ExitDecision::AskFrontend
        }
    }

    /// Remembers the code of the exit being held, so confirming keeps it.
    fn hold_code(&self, code: Option<i32>) {
        self.held_code.store(code.unwrap_or(0), Ordering::SeqCst);
        self.held_has_code.store(code.is_some(), Ordering::SeqCst);
    }

    /// The frontend is done (installed, or failed and still wants out).
    /// Returns the code to exit with: the held exit's, or 0.
    pub fn confirm(&self) -> i32 {
        self.confirmed.store(true, Ordering::SeqCst);
        if self.held_has_code.load(Ordering::SeqCst) {
            self.held_code.load(Ordering::SeqCst)
        } else {
            0
        }
    }

    /// The user cancelled the exit; the next «Salir» asks again.
    pub fn cancel(&self) {
        self.asked.store(false, Ordering::SeqCst);
    }
}

/// Whether an exit with this code may wait for the update. A restart
/// (`relaunch()` after «Reiniciar ahora») cannot be held and has installed already.
pub(crate) fn gate_applies(code: Option<i32>) -> bool {
    code != Some(tauri::RESTART_EXIT_CODE)
}

/// Whether an exit with this code is held so the frontend installs the update
/// first. A restart never reaches the gate, and neither does an exit without
/// the window that would answer (the last window was closed: nobody could ever
/// release the gate), so neither uses up the question.
pub(crate) fn hold_exit(gate: &ExitGate, code: Option<i32>, window_alive: bool) -> bool {
    if !gate_applies(code) || !window_alive || gate.request() != ExitDecision::AskFrontend {
        return false;
    }
    gate.hold_code(code);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_restart_never_goes_through_the_gate() {
        assert!(!gate_applies(Some(tauri::RESTART_EXIT_CODE)));
        assert!(gate_applies(Some(0)));
        assert!(gate_applies(None));
    }

    #[test]
    fn exit_without_pending_update_is_allowed() {
        let gate = ExitGate::default();
        assert_eq!(gate.request(), ExitDecision::Allow);
        assert_eq!(gate.request(), ExitDecision::Allow);
    }

    #[test]
    fn exit_with_pending_update_asks_the_frontend_once() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert_eq!(gate.request(), ExitDecision::AskFrontend);
        // A second «Salir» while the frontend has not answered goes through.
        assert_eq!(gate.request(), ExitDecision::Allow);
    }

    #[test]
    fn confirmed_exit_is_allowed() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert_eq!(gate.request(), ExitDecision::AskFrontend);
        gate.confirm();
        assert_eq!(gate.request(), ExitDecision::Allow);
    }

    #[test]
    fn cancelled_exit_asks_again_next_time() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert_eq!(gate.request(), ExitDecision::AskFrontend);
        gate.cancel();
        assert_eq!(gate.request(), ExitDecision::AskFrontend);
    }

    #[test]
    fn hold_exit_without_pending_update_is_false() {
        let gate = ExitGate::default();
        assert!(!hold_exit(&gate, None, true));
        assert!(!hold_exit(&gate, Some(0), true));
    }

    #[test]
    fn hold_exit_with_pending_update_and_restart_code_is_false() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert!(!hold_exit(&gate, Some(tauri::RESTART_EXIT_CODE), true));
        // The restart did not use up the question: a real exit still asks.
        assert!(hold_exit(&gate, Some(0), true));
    }

    #[test]
    fn hold_exit_with_pending_update_holds_once() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert!(hold_exit(&gate, None, true));
        assert!(!hold_exit(&gate, None, true));
    }

    #[test]
    fn hold_exit_without_the_window_is_false_and_keeps_the_question() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        // Last window closed: nobody would hear the question, so the app exits.
        assert!(!hold_exit(&gate, None, false));
        assert!(hold_exit(&gate, Some(0), true));
    }

    #[test]
    fn confirm_exits_with_the_held_code() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert!(hold_exit(&gate, Some(3), true));
        assert_eq!(gate.confirm(), 3);
    }

    #[test]
    fn confirm_exits_with_zero_when_the_held_exit_had_no_code() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert!(hold_exit(&gate, None, true));
        assert_eq!(gate.confirm(), 0);
    }

    #[test]
    fn confirm_without_a_held_exit_is_zero() {
        assert_eq!(ExitGate::default().confirm(), 0);
    }

    #[test]
    fn clearing_pending_resets_the_question() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert_eq!(gate.request(), ExitDecision::AskFrontend);
        gate.set_pending(false);
        assert_eq!(gate.request(), ExitDecision::Allow);
        gate.set_pending(true);
        assert_eq!(gate.request(), ExitDecision::AskFrontend);
    }
}
