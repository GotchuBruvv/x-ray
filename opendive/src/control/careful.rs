//! X-RAY: which steps wait for the person. DeskDive asks before every Enter,
//! because it does not know where that goes, and never before a click on a
//! point. Here the thing that is pressed is asked for its name first. So a
//! click on Send waits, and Enter in a search field does not. What cannot be
//! found out is treated as DeskDive treats it.
use super::{Action, ControlError, Target, Update, work::Work};
#[cfg(windows)]
use crate::desktop::semantic::touch::{self, Kind, Touched};

/// None: DeskDive decides.
#[cfg(not(windows))]
pub(super) async fn judge(_: &Update, _: &mut Work) -> Result<Option<bool>, ControlError> {
    Ok(None)
}

#[cfg(windows)]
pub(super) async fn judge(update: &Update, work: &mut Work) -> Result<Option<bool>, ControlError> {
    if !crate::island::enabled() {
        return Ok(None);
    }
    let point = match update {
        Update::Ready(
            Action::Click {
                target: Target::Point(point),
                ..
            }
            | Action::Drag {
                to: Target::Point(point),
                ..
            },
        ) => Some(*point),
        _ => None,
    };
    if let Some(point) = point {
        let bounds = work.before().await?.bounds;
        let Ok((x, y)) = point.to_pixel(bounds) else {
            return Ok(None);
        };
        return Ok(touch::at(x, y)
            .await
            .and_then(|hit| risky(&hit).then_some(true)));
    }
    let keys = match update {
        Update::Ready(Action::Key { chord }) => chord
            .iter()
            .map(|key| key.to_ascii_lowercase())
            .collect::<Vec<_>>(),
        Update::Ready(Action::Text(text)) if super::gate::requires_review(update) => {
            // Lines and words that would matter in a terminal. In a page of text they are only text.
            return Ok(touch::focused().await.and_then(|field| {
                words_only(&field, text.contains(['\r', '\n'])).then_some(false)
            }));
        }
        _ => return Ok(None),
    };
    let keys = keys.iter().map(String::as_str).collect::<Vec<_>>();
    if !super::gate::requires_review(update) {
        return Ok(None);
    }
    let Some(field) = touch::focused().await else {
        return Ok(None);
    };
    Ok(harmless(&keys, &field).then_some(false))
}

#[cfg(windows)]
const TERMINALS: [&str; 10] = [
    "windowsterminal.exe",
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
    "conhost.exe",
    "openconsole.exe",
    "wsl.exe",
    "mintty.exe",
    "putty.exe",
    "powershell_ise.exe",
];
/// Enter is a new line or the next cell in these.
#[cfg(windows)]
const EDITORS: [&str; 7] = [
    "notepad.exe",
    "winword.exe",
    "excel.exe",
    "wordpad.exe",
    "onenote.exe",
    "soffice.bin",
    "notepad++.exe",
];
#[cfg(windows)]
const BROWSERS: [&str; 6] = [
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "brave.exe",
    "vivaldi.exe",
    "opera.exe",
];

#[cfg(windows)]
fn terminal(field: &Touched) -> bool {
    TERMINALS.contains(&field.app.as_str()) || field.name.to_lowercase().contains("terminal")
}

#[cfg(windows)]
fn words_only(field: &Touched, lines: bool) -> bool {
    !terminal(field)
        && match field.kind {
            Kind::Page | Kind::Field if EDITORS.contains(&field.app.as_str()) => true,
            // One line of text sends nothing by itself.
            Kind::Page | Kind::Field => !lines && !field.app.is_empty(),
            _ => false,
        }
}

/// Only what is known to change nothing that matters.
#[cfg(windows)]
fn harmless(keys: &[&str], field: &Touched) -> bool {
    if terminal(field) || field.app.is_empty() {
        return false;
    }
    let text = matches!(field.kind, Kind::Field | Kind::Page);
    match keys {
        ["enter" | "return" | "kp_enter"] => match field.kind {
            Kind::Press | Kind::Pick => !risky(field),
            Kind::Field | Kind::Page => {
                EDITORS.contains(&field.app.as_str()) || looks_up(&field.name)
            }
            Kind::Other => false,
        },
        // Inside text these take away letters, elsewhere they take away files.
        ["backspace" | "delete" | "del"]
        | ["ctrl" | "control" | "shift", "backspace" | "delete" | "del"] => text,
        // The tab can be opened again.
        ["ctrl" | "control", "w"] => BROWSERS.contains(&field.app.as_str()),
        _ => false,
    }
}

/// A field where Enter looks something up or goes somewhere.
#[cfg(windows)]
fn looks_up(name: &str) -> bool {
    let name = name.to_lowercase();
    [
        "search",
        "address",
        "find",
        "filter",
        "url",
        "look up",
        "go to",
        "file name",
    ]
    .iter()
    .any(|word| name.contains(word))
}

/// Something is sent, paid, given away or gone for good. Long names are what somebody wrote, not what a button is called.
#[cfg(windows)]
fn risky(hit: &Touched) -> bool {
    let words = hit.name.split_whitespace().count();
    let most = match hit.kind {
        Kind::Press => 6,
        Kind::Pick => 0,
        // An unnamed place in a list or a page: the bin on the desktop, for something that is dropped.
        Kind::Field | Kind::Page | Kind::Other => return false,
    };
    if hit.name.to_lowercase().contains("recycle bin") {
        return true;
    }
    words <= most
        && !hit
            .name
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            // The names of programs and views, not of something that is done.
            .any(|word| matches!(word, "terminal" | "shell" | "feedback" | "settings"))
        && super::gate::destructive(&hit.name)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn on(kind: Kind, name: &str, app: &str) -> Touched {
        Touched {
            kind,
            name: name.into(),
            app: app.into(),
        }
    }

    #[test]
    fn a_click_waits_when_something_is_sent_or_gone() {
        for name in [
            "Send",
            "Delete",
            "Pay now",
            "Buy now",
            "Submit order",
            "Send (Ctrl+Enter)",
            "Löschen",
        ] {
            assert!(risky(&on(Kind::Press, name, "chrome.exe")), "{name}");
        }
        for name in [
            "Save",
            "Next",
            "Send feedback",
            "Terminal",
            "How to buy a house in ten easy steps",
            "",
        ] {
            assert!(!risky(&on(Kind::Press, name, "chrome.exe")), "{name}");
        }
        assert!(!risky(&on(Kind::Pick, "Buy milk", "chrome.exe")));
        assert!(risky(&on(Kind::Pick, "Recycle Bin", "explorer.exe")));
    }

    #[test]
    fn enter_goes_on_only_where_it_looks_something_up_or_breaks_a_line() {
        let enter = |kind, name, app| harmless(&["enter"], &on(kind, name, app));
        assert!(enter(Kind::Field, "Address and search bar", "chrome.exe"));
        assert!(enter(Kind::Field, "Search", "chrome.exe"));
        assert!(enter(Kind::Page, "Text editor", "notepad.exe"));
        assert!(enter(Kind::Pick, "Budget.xlsx", "explorer.exe"));
        assert!(!enter(Kind::Field, "Type a message", "chrome.exe"));
        assert!(!enter(Kind::Field, "Message Body", "chrome.exe"));
        assert!(!enter(Kind::Field, "", "chrome.exe"));
        assert!(!enter(Kind::Other, "Pane", "chrome.exe"));
        assert!(!enter(Kind::Press, "Send", "chrome.exe"));
        assert!(!enter(Kind::Field, "Search", "windowsterminal.exe"));
        assert!(!enter(Kind::Field, "Terminal 1, pwsh", "code.exe"));
    }

    #[test]
    fn delete_goes_on_in_text_and_waits_for_files() {
        assert!(harmless(
            &["delete"],
            &on(Kind::Field, "Name", "chrome.exe")
        ));
        assert!(!harmless(
            &["delete"],
            &on(Kind::Pick, "Budget.xlsx", "explorer.exe")
        ));
        assert!(!harmless(
            &["shift", "delete"],
            &on(Kind::Pick, "a", "explorer.exe")
        ));
        assert!(!harmless(
            &["alt", "f4"],
            &on(Kind::Page, "", "notepad.exe")
        ));
        assert!(harmless(&["ctrl", "w"], &on(Kind::Page, "", "chrome.exe")));
        assert!(!harmless(
            &["ctrl", "w"],
            &on(Kind::Page, "", "winword.exe")
        ));
    }

    #[test]
    fn words_of_a_terminal_are_only_words_in_a_text() {
        assert!(words_only(&on(Kind::Page, "", "notepad.exe"), true));
        assert!(words_only(&on(Kind::Field, "Subject", "chrome.exe"), false));
        assert!(!words_only(
            &on(Kind::Field, "Type a message", "chrome.exe"),
            true
        ));
        assert!(!words_only(
            &on(Kind::Page, "", "windowsterminal.exe"),
            false
        ));
        assert!(!words_only(&on(Kind::Other, "", "game.exe"), false));
    }
}
