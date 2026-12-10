//! Exit gate: lets a downloaded update install when the app really quits.

use std::sync::atomic::{AtomicBool, Ordering};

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

    /// The frontend is done (installed, or failed and still wants out).
    pub fn confirm(&self) {
        self.confirmed.store(true, Ordering::SeqCst);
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
/// first. A restart never reaches the gate, so it does not use up the question.
pub(crate) fn hold_exit(gate: &ExitGate, code: Option<i32>) -> bool {
    gate_applies(code) && gate.request() == ExitDecision::AskFrontend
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
        assert!(!hold_exit(&gate, None));
        assert!(!hold_exit(&gate, Some(0)));
    }

    #[test]
    fn hold_exit_with_pending_update_and_restart_code_is_false() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert!(!hold_exit(&gate, Some(tauri::RESTART_EXIT_CODE)));
        // The restart did not use up the question: a real exit still asks.
        assert!(hold_exit(&gate, Some(0)));
    }

    #[test]
    fn hold_exit_with_pending_update_holds_once() {
        let gate = ExitGate::default();
        gate.set_pending(true);
        assert!(hold_exit(&gate, None));
        assert!(!hold_exit(&gate, None));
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
