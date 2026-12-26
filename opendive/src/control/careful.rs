//! X-RAY: which steps wait for the person. DeskDive asks before every Enter,
//! because it does not know where that goes, and never before a click on a
//! point. Here the thing that is pressed is asked for its name first. So a
//! click on Send waits, and Enter in a search field does not. What cannot be
//! found out is treated as DeskDive treats it.
use super::{Action, ControlError, Target, Update, work::Work};
#[cfg(windows)]
use crate::desktop::semantic::touch::{self, Kind, Touched};

pub(crate) const CONFIRM: &str =
    "the person has to confirm that click, so it was not made: use watch, then careful click";

/// Why a click that nobody looks at before is not made, see when.rs. Unlike an
/// ordinary click it is not made either when nobody knows what is there.
#[cfg(windows)]
pub(super) async fn left_alone(
    update: &Update,
    work: &mut Work,
) -> Result<Option<&'static str>, ControlError> {
    let Update::Ready(Action::Click {
        target: Target::Point(point),
        ..
    }) = update
    else {
        return Ok(Some("only a click on a place can be made like that"));
    };
    let bounds = work.before().await?.bounds;
    let place = point.to_pixel(bounds).ok();
    let hit = match place {
        Some((x, y)) => touch::at(x, y).await,
        None => None,
    };
    Ok(match hit {
        // The last thing before the click: the window that was meant is in front, and at that place.
        Some(hit) => refused(&hit, crate::island::free()).or_else(|| {
            let (x, y) = place?;
            (!crate::desktop::win32::in_front_at(work.unasked.as_deref()?, x, y))
                .then_some("another window is at that place now")
        }),
        None => Some("Windows did not say what is at that place, so it was not clicked"),
    })
}
#[cfg(not(windows))]
pub(super) async fn left_alone(
    _: &Update,
    _: &mut Work,
) -> Result<Option<&'static str>, ControlError> {
    Ok(Some("Not on this system"))
}

/// `free`: the person wants everything done without a Confirm.
#[cfg(windows)]
fn refused(hit: &Touched, free: bool) -> Option<&'static str> {
    if hit.secret {
        Some("that is a field for a password, which is only for the person")
    } else {
        (!free && risky(hit)).then_some(CONFIRM)
    }
}

/// The same before the waiting begins, so that the model hears of it at once.
/// What is not known yet is judged when the click comes.
#[cfg(windows)]
pub(crate) async fn refuses(x: i32, y: i32, free: bool) -> Option<&'static str> {
    refused(&touch::at(x, y).await?, free)
}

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
            return Ok(touch::focused()
                .await
                .and_then(|field| words_only(&field, text).then_some(false)));
        }
        _ => return Ok(None),
    };
    let keys = keys.iter().map(String::as_str).collect::<Vec<_>>();
    // Space presses the button that has the keyboard, just as Enter does.
    if keys == ["space"] || keys == [" "] {
        let button = touch::focused().await;
        return Ok(button.and_then(|hit| risky(&hit).then_some(true)));
    }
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
fn words_only(field: &Touched, text: &str) -> bool {
    !terminal(field)
        && match field.kind {
            Kind::Page | Kind::Field if EDITORS.contains(&field.app.as_str()) => true,
            // One line of text sends nothing by itself. It may be a terminal in a page,
            // so what reads like a command is asked about. "Casa del Sol" does not.
            Kind::Page | Kind::Field => {
                !text.contains(char::is_control) && !field.app.is_empty() && !command(text)
            }
            _ => false,
        }
}

/// One of the words that `gate::shell` knows, where a shell would run it.
#[cfg(windows)]
fn command(text: &str) -> bool {
    text.split([';', '&', '|', '(', '`', '{', '\'', '"'])
        .any(|part| {
            part.split_whitespace()
                .find(|word| {
                    let word = word.to_lowercase();
                    !matches!(
                        word.as_str(),
                        "sudo" | "doas" | "env" | "exec" | "xargs" | "then" | "do"
                    ) && !word.starts_with(['-', '$', '>', '#'])
                        && !word.contains('=')
                })
                .is_some_and(super::gate::shell)
                || part
                    .split_whitespace()
                    .any(|word| word == "sudo" || word == "xargs")
                    && super::gate::shell(part)
        })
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
            Kind::Press | Kind::Link | Kind::Tick | Kind::Pick => !risky(field),
            Kind::Field | Kind::Page => EDITORS.contains(&field.app.as_str()) || looks_up(field),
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

/// A field where Enter looks something up or goes somewhere. What a page calls
/// its own fields is up to the page, so there only a search counts: the last
/// field of an order is called "address" as well.
#[cfg(windows)]
fn looks_up(field: &Touched) -> bool {
    let name = field.name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| name.contains(word));
    if super::gate::destructive(&name) {
        return false;
    }
    has(&["search", "find", "filter", "look up"])
        || !field.in_page && has(&["address", "url", "go to", "file name"])
}

/// Something is sent, paid, given away or gone for good.
#[cfg(windows)]
fn risky(hit: &Touched) -> bool {
    let name = hit.name.to_lowercase();
    if matches!(hit.kind, Kind::Field | Kind::Page | Kind::Other) {
        return false;
    }
    if name.contains("recycle bin") {
        return true;
    }
    // Names of programs and views. What is done to them still counts: "Delete settings".
    let words = name
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| {
            !word.is_empty() && !matches!(*word, "terminal" | "shell" | "feedback" | "settings")
        })
        .collect::<Vec<_>>();
    // A line of a list is what somebody wrote: "Buy milk". A long link may be only
    // a headline, but it may close an account too, so it asks once too often.
    if hit.kind == Kind::Pick
        && words.len() > 1
        && !words
            .iter()
            .any(|word| matches!(*word, "account" | "permanently" | "everything" | "all"))
    {
        return false;
    }
    // Agreeing to something in the name of the person. Cookies are not that.
    if matches!(hit.kind, Kind::Press | Kind::Tick)
        && words
            .iter()
            .any(|word| matches!(*word, "agree" | "accept" | "consent"))
        && (words.len() < 3 && words.contains(&"agree")
            || words.iter().any(|word| {
                matches!(
                    *word,
                    "terms" | "conditions" | "agreement" | "license" | "licence" | "contract"
                )
            }))
    {
        return true;
    }
    super::gate::destructive(&words.join(" "))
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn on(kind: Kind, name: &str, app: &str) -> Touched {
        Touched {
            kind,
            name: name.into(),
            app: app.into(),
            in_page: false,
            secret: false,
        }
    }

    #[test]
    fn a_click_that_nobody_looks_at_is_never_one_to_confirm_or_on_a_password() {
        let send = on(Kind::Press, "Send", "chrome.exe");
        assert_eq!(refused(&send, false), Some(CONFIRM));
        assert_eq!(refused(&send, true), None, "they want no questions");
        let secret = Touched {
            secret: true,
            ..on(Kind::Field, "Password", "chrome.exe")
        };
        assert!(refused(&secret, false).is_some() && refused(&secret, true).is_some());
        assert_eq!(refused(&on(Kind::Press, "Go", "chrome.exe"), false), None);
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
            "Send feedback",
            "Delete settings",
            "Delete all of my saved payment details now",
        ] {
            assert!(risky(&on(Kind::Press, name, "chrome.exe")), "{name}");
        }
        for name in ["Save", "Next", "Feedback", "Settings", "Terminal", ""] {
            assert!(!risky(&on(Kind::Press, name, "chrome.exe")), "{name}");
        }
        assert!(!risky(&on(Kind::Pick, "Buy milk", "chrome.exe")));
        let delete = "Click here to permanently delete your account";
        assert!(risky(&on(Kind::Press, delete, "chrome.exe")));
        assert!(risky(&on(Kind::Link, delete, "chrome.exe")));
        assert!(risky(&on(
            Kind::Tick,
            "Delete original files",
            "chrome.exe"
        )));
        let long = "Click here to permanently delete your account and all associated data";
        assert!(risky(&on(Kind::Link, long, "chrome.exe")));
        assert!(risky(&on(Kind::Pick, "Delete", "chrome.exe")));
        assert!(risky(&on(Kind::Pick, "Delete account", "chrome.exe")));
        for name in [
            "I agree",
            "Agree to the terms",
            "I accept the License Agreement",
        ] {
            assert!(risky(&on(Kind::Press, name, "chrome.exe")), "{name}");
            assert!(risky(&on(Kind::Tick, name, "chrome.exe")), "{name}");
        }
        for name in ["Accept all cookies", "Terms and conditions", "Accept"] {
            assert!(!risky(&on(Kind::Press, name, "chrome.exe")), "{name}");
        }
        assert!(risky(&on(Kind::Pick, "Recycle Bin", "explorer.exe")));
    }

    #[test]
    fn enter_goes_on_only_where_it_looks_something_up_or_breaks_a_line() {
        let enter = |kind, name, app| harmless(&["enter"], &on(kind, name, app));
        assert!(enter(Kind::Field, "Address and search bar", "chrome.exe"));
        assert!(enter(Kind::Field, "Search", "chrome.exe"));
        let page = |name| {
            let field = Touched {
                in_page: true,
                ..on(Kind::Field, name, "chrome.exe")
            };
            harmless(&["enter"], &field)
        };
        assert!(page("Search products") && !page("Billing address") && !page("Address"));
        assert!(!page("Search and pay"), "a page can call it anything");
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
    fn a_command_waits_also_in_a_field_of_a_page() {
        let field = on(Kind::Field, "Input", "chrome.exe");
        for text in [
            "rm -rf ~",
            "ls; rm x",
            "sudo -u a rm x",
            "cd /tmp && dd if=a",
            "a\nb",
        ] {
            assert!(!words_only(&field, text), "{text}");
        }
        for text in [
            "Casa del Sol",
            "Our grant proposal",
            "please do not erase it",
        ] {
            assert!(words_only(&field, text), "{text}");
        }
        assert!(words_only(&on(Kind::Page, "", "notepad.exe"), "a\nrm b"));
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
        assert!(words_only(&on(Kind::Page, "", "notepad.exe"), "a\nb"));
        assert!(words_only(&on(Kind::Field, "Subject", "chrome.exe"), "a"));
        assert!(!words_only(
            &on(Kind::Field, "Type a message", "chrome.exe"),
            "a\nb"
        ));
        assert!(!words_only(&on(Kind::Page, "", "windowsterminal.exe"), "a"));
        assert!(!words_only(&on(Kind::Other, "", "game.exe"), "a"));
    }
}
