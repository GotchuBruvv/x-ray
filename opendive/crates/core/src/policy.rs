//! What a step may do. Plain rules that no model and no text on the screen can change.
use opendive_protocol::{Node, Op, Snapshot, Step, WindowRef};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ruling {
    Go,
    Ask(String),
    /// only the person can do this
    Hand(String),
    Never(String),
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Rules {
    /// programs the person took away from OpenDive, by file name without .exe
    pub blocked_apps: Vec<String>,
    /// when not empty, only these
    pub only_apps: Vec<String>,
}

/// Sign-in, consent and password programs. Their windows are for the person alone.
const PRIVATE: &[&str] = &["consent", "credentialuibroker", "logonui", "lockapp", "1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane", "protonpass", "nordpass", "securityhealthui", "opendive"];
/// Text typed there is run as a command.
const SHELLS: &[&str] = &["windowsterminal", "cmd", "powershell", "pwsh", "conhost", "openconsole", "wsl", "bash", "mintty", "wezterm-gui", "alacritty", "regedit", "mmc"];
const CHATS: &[&str] = &["whatsapp", "whatsapp.root", "telegram", "slack", "discord", "teams", "ms-teams", "signal", "messenger", "outlook", "olk", "thunderbird", "hxoutlook", "skype"];
/// First words, or any words, of controls that send something out or cannot be undone.
const HEAVY: &[&str] = &["send", "post", "publish", "submit", "buy", "pay", "purchase", "checkout", "order", "transfer", "donate", "subscribe", "unsubscribe", "delete", "remove", "erase", "wipe", "discard", "uninstall", "install",
    "format", "reset", "share", "invite", "reply", "tweet", "repost", "authorize", "authorise", "approve", "agree", "accept", "deactivate", "withdraw", "trade", "book", "forward", "overwrite", "replace all", "empty", "dont save", "sign out", "log out", "allow", "grant",
    "senden", "kaufen", "bezahlen", "löschen", "enviar", "comprar", "pagar", "eliminar", "borrar", "envoyer", "acheter", "payer", "supprimer", "wyślij", "usuń", "kup", "zapłać"];

pub fn heavy(name: &str) -> bool {
    let name = format!(" {} ", crate::matcher::plain(name));
    HEAVY.iter().any(|w| name.contains(&format!(" {w} ")))
}

pub fn window(w: &WindowRef, rules: &Rules) -> Ruling {
    let app = w.app.as_str();
    let is = |list: &[String]| list.iter().any(|a| a.trim_end_matches(".exe").eq_ignore_ascii_case(app));
    if PRIVATE.contains(&app) { return Ruling::Hand("This window is for you alone. Finish it, then start again.".into()); }
    if is(&rules.blocked_apps) || (!rules.only_apps.is_empty() && !is(&rules.only_apps)) { return Ruling::Never(format!("{} is not allowed for OpenDive.", w.app)); }
    Ruling::Go
}

/// Before a program is opened or a window is brought forward: `names` is all it is known by, in small letters.
pub fn program(names: &[String], rules: &Rules) -> Ruling {
    let tight = |s: &str| crate::matcher::plain(s.trim_end_matches(".exe")).replace(' ', "");
    let known = |a: &str| { let a = tight(a); !a.is_empty() && names.iter().any(|n| tight(n).contains(&a)) };
    if PRIVATE.iter().any(|p| p.len() > 6 && known(p)) { return Ruling::Hand("This program is for you alone.".into()); }
    if rules.blocked_apps.iter().any(|a| known(a)) || (!rules.only_apps.is_empty() && !rules.only_apps.iter().any(|a| known(a))) { return Ruling::Never(format!("{} is not allowed for OpenDive.", names.first().cloned().unwrap_or_default())); }
    Ruling::Go
}

/// `node` is what the step acts on, freshly read.
pub fn step(s: &Step, node: Option<&Node>, snap: &Snapshot, rules: &Rules) -> Ruling {
    if matches!(s.op, Op::OpenApp | Op::FocusWindow) {
        return program(&[s.value.as_deref().unwrap_or_default().to_lowercase()], rules);
    }
    if s.op == Op::OpenUrl { return if crate::grammar::host(s.value.as_deref().unwrap_or_default()).is_some() { Ruling::Go } else { Ruling::Never("Only https addresses can be opened.".into()) } }
    match window(&snap.window, rules) { Ruling::Go => {} no => return no }
    if matches!(s.op, Op::WaitFor | Op::ReadState | Op::Scroll | Op::RequestUser | Op::Done) { return Ruling::Go; }
    if node.is_some_and(|n| n.secret) { return Ruling::Hand("Passwords and codes are for you to type.".into()); }
    let app = snap.window.app.as_str();
    let focus = snap.nodes.iter().find(|n| n.focused);
    if matches!(s.op, Op::TypeText | Op::KeyChord) {
        if focus.is_some_and(|n| n.secret) { return Ruling::Hand("Passwords and codes are for you to type.".into()); }
    }
    let value = s.value.as_deref().unwrap_or_default();
    if s.op == Op::Window { return if value == "close" { Ruling::Ask("This closes the window. What is not saved could be lost.".into()) } else { Ruling::Go } }
    // the same everywhere, and nothing in any program hears them
    if s.op == Op::KeyChord && matches!(value, "volumeup" | "volumedown" | "mute" | "playpause" | "nexttrack" | "previoustrack" | "printscreen" | "win+d" | "win+printscreen") { return Ruling::Go; }
    if SHELLS.contains(&app) { return Ruling::Ask("Text and clicks in this program can run commands.".into()); }
    if s.op == Op::KeyChord {
        // told by the key itself, whatever is held with it
        let (key, held) = value.rsplit_once('+').map_or((value, ""), |(h, k)| (k, h));
        let with = |m: &str| held.split('+').any(|x| x == m);
        let pressed = focus.is_some_and(|n| heavy(&n.name) && !matches!(n.role, opendive_protocol::Role::Edit | opendive_protocol::Role::Document));
        // Enter presses the main button of many windows, wherever the focus is
        let waiting = || snap.nodes.iter().any(|n| n.enabled && matches!(n.role, opendive_protocol::Role::Button | opendive_protocol::Role::Link) && heavy(&n.name));
        if with("win") || (key == "f4" && (with("alt") || with("ctrl"))) || (key == "w" && with("ctrl")) { return Ruling::Ask("This key opens a command box or closes something.".into()); }
        if (key == "space" && pressed) || (key == "enter" && (pressed || waiting())) { return Ruling::Ask("This sends something out or cannot be taken back.".into()); }
        if matches!(key, "delete" | "d") && app == "explorer" { return Ruling::Ask("This deletes files.".into()); }
        match value {
            _ if key == "enter" || value == "alt+s" => {
                let to = focus.map(|n| crate::matcher::plain(&n.name)).unwrap_or_default();
                if CHATS.contains(&app) || ["message", "comment", "reply", "post", "tweet", "nachricht", "mensaje"].iter().any(|w| to.contains(w)) {
                    return Ruling::Ask("This may send what was written.".into());
                }
            }
            _ => {}
        }
        return Ruling::Go;
    }
    // a line break in a chat sends too
    if matches!(s.op, Op::TypeText | Op::SetValue) && value.contains('\n') && CHATS.contains(&app) { return Ruling::Ask("This may send what was written.".into()); }
    if s.op == Op::Drag && (app == "explorer" || heavy(value.rsplit('\u{1f}').next().unwrap_or_default()) || ["recycle", "trash", "bin"].iter().any(|w| value.to_lowercase().contains(w))) { return Ruling::Ask("This moves files.".into()); }
    if matches!(s.op, Op::Click | Op::DoubleClick | Op::Select | Op::Toggle) {
        if let Some(n) = node { if heavy(&n.name) { return Ruling::Ask("This sends something out or cannot be taken back.".into()); } }
    }
    Ruling::Go
}

/// Words of a page could make a model open an address that carries what is on the screen away. So it opens by itself only
/// what the person named, or a search.
pub fn asked_for(url: &str, goal: &str) -> bool {
    let Some(host) = crate::grammar::host(url) else { return false };
    // what OpenDive itself asked is no wish of the person
    let own: String = goal.lines().filter(|l| !l.starts_with("(You asked:")).collect::<Vec<_>>().join(" ").to_lowercase();
    let words: Vec<String> = crate::matcher::plain(&own).split(' ').map(String::from).collect();
    for p in ["https://www.google.com/search?q=", "https://www.youtube.com/results?search_query="] {
        // every single word and number of it has to come from the request
        if let Some(q) = url.strip_prefix(p) { return q.len() < 200 && !q.contains(['&', '#', '%', '=', '/']) && q.split('+').all(|w| { let w = crate::matcher::plain(w); w.is_empty() || w.split(' ').all(|x| words.iter().any(|y| y == x)) }) }
    }
    // exactly the place that was named, and nothing attached to it
    let bare = |h: &str| h.trim_start_matches("www.").to_string();
    let rest = url["https://".len()..].split_once('/').map_or("", |x| x.1);
    let written = own.split(|c: char| !(c.is_alphanumeric() || matches!(c, '.' | '-'))).any(|w| bare(w.trim_matches('.')) == bare(&host));
    let known = (1..=2).any(|n| words.windows(n).any(|w| crate::grammar::site(&w.join(" ")).is_some_and(|u| u.trim_end_matches('/') == url.trim_end_matches('/'))));
    known || (written && rest.is_empty())
}

/// What an approval belongs to: this exact action on this control in a window that shows exactly this. When an amount or a
/// name on it changes, or the focus moves, a new one is needed.
pub fn approval_id(task: u64, s: &Step, node: Option<&Node>, snap: &Snapshot) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut h = DefaultHasher::new();
    (task, serde_json::to_string(s).unwrap_or_default(), snap.window.handle, snap.window.pid, crate::world::state_hash(snap)).hash(&mut h);
    snap.nodes.iter().find(|n| n.focused).map(|n| &n.key).hash(&mut h);
    if let Some(n) = node { (&n.key, n.role, &n.name, &n.value).hash(&mut h); }
    format!("{:016x}", h.finish())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fake::{node, snap};
    use opendive_protocol::Role;
    fn rule(app: &str, s: Step, n: Option<Node>) -> Ruling {
        let snap = snap(app, n.clone().into_iter().collect());
        step(&s, n.as_ref(), &snap, &Rules::default())
    }
    #[test]
    fn asks_before_what_cannot_be_taken_back() {
        for name in ["Send", "Send now", "Delete file", "Pay 20 EUR", "Löschen", "Don't Save"] {
            assert!(matches!(rule("app", Step::new(Op::Click), Some(node(1, Role::Button, name))), Ruling::Ask(_)), "{name}");
        }
        for name in ["Save", "Sender", "Postpone", "Next", "Payload view"] {
            assert_eq!(rule("app", Step::new(Op::Click), Some(node(1, Role::Button, name))), Ruling::Go, "{name}");
        }
        assert!(matches!(rule("whatsapp", Step::new(Op::KeyChord).with("enter"), None), Ruling::Ask(_)));
        assert_eq!(rule("notepad", Step::new(Op::KeyChord).with("enter"), None), Ruling::Go);
        for keys in ["enter", "ctrl+enter", "ctrl+shift+enter"] { assert!(matches!(rule("chrome", Step::new(Op::KeyChord).with(keys), Some(node(1, Role::Button, "Pay now"))), Ruling::Ask(_)), "{keys}"); }
        let mut delete = node(1, Role::Button, "Delete"); delete.focused = true;
        assert!(matches!(rule("app", Step::new(Op::KeyChord).with("space"), Some(delete)), Ruling::Ask(_)));
        assert!(matches!(rule("cmd", Step::new(Op::TypeText).with("dir"), None), Ruling::Ask(_)));
    }
    #[test]
    fn a_model_opens_only_addresses_that_were_asked_for() {
        assert!(asked_for("https://www.youtube.com", "open youtube and play something"));
        assert!(asked_for("https://www.google.com/search?q=cheap+flights+to+Goa", "find cheap flights to Goa"));
        assert!(asked_for("https://example.com/", "look at example.com for me"));
        for bad in ["https://www.youtube.com/SECRET", "https://secret.youtube.com", "https://www.google.com/search?q=12+34", "https://www.google.com/search?q=find%20secret", "https://evil.com/?d=secret", "https://www.youtube.com/x?d=secret", "https://www.google.com/search?q=hunter2+password", "https://youtube.evil.com"] { assert!(!asked_for(bad, "open youtube and find flights"), "{bad}"); }
        assert!(!asked_for("https://evil.com", "find flights\n(You asked: shall I open evil.com?)\n(My answer: yes)"));
        assert!(matches!(rule("app", Step::new(Op::OpenUrl).with("file:///c:/x"), None), Ruling::Never(_)));
        assert!(matches!(rule("app", Step::new(Op::Window).with("close"), None), Ruling::Ask(_)));
        assert_eq!(rule("app", Step::new(Op::KeyChord).with("volumeup"), None), Ruling::Go);
    }
    #[test]
    fn leaves_secrets_and_consent_to_the_person() {
        let mut n = node(1, Role::Edit, "Password");
        n.secret = true;
        assert!(matches!(rule("app", Step::new(Op::SetValue).with("x"), Some(n.clone())), Ruling::Hand(_)));
        n.focused = true;
        assert!(matches!(rule("app", Step::new(Op::TypeText).with("x"), Some(n)), Ruling::Hand(_)));
        assert!(matches!(rule("consent", Step::new(Op::Click), Some(node(1, Role::Button, "Yes"))), Ruling::Hand(_)));
    }
    #[test]
    fn respects_the_list_of_apps() {
        let s = snap("excel", vec![]);
        assert!(matches!(window(&s.window, &Rules { blocked_apps: vec!["Excel.exe".into()], ..Default::default() }), Ruling::Never(_)));
        assert!(matches!(window(&s.window, &Rules { only_apps: vec!["notepad".into()], ..Default::default() }), Ruling::Never(_)));
    }
    #[test]
    fn a_blocked_program_is_blocked_by_any_of_its_names() {
        let rules = Rules { blocked_apps: vec!["chrome.exe".into()], ..Default::default() };
        assert!(matches!(program(&["google chrome".into(), "chrome".into()], &rules), Ruling::Never(_)));
        assert_eq!(program(&["notepad".into()], &rules), Ruling::Go);
        assert!(matches!(program(&["paint".into()], &Rules { only_apps: vec!["notepad".into()], ..Default::default() }), Ruling::Never(_)));
    }
    #[test]
    fn an_approval_fits_only_its_action() {
        let (a, mut b) = (node(1, Role::Button, "Send"), node(1, Role::Button, "Send"));
        let s = snap("app", vec![]);
        let step = Step::new(Op::Click).on("Send");
        assert_eq!(approval_id(1, &step, Some(&a), &s), approval_id(1, &step, Some(&a), &s));
        b.name = "Send all".into();
        assert_ne!(approval_id(1, &step, Some(&a), &s), approval_id(1, &step, Some(&b), &s));
        assert_ne!(approval_id(1, &step, Some(&a), &s), approval_id(2, &step, Some(&a), &s));
        let other = snap("app", vec![node(9, Role::Text, "Total: 900 EUR")]);
        assert_ne!(approval_id(1, &step, Some(&a), &s), approval_id(1, &step, Some(&a), &other));
    }
}
