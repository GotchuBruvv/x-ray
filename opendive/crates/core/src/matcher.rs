//! Finds the control that a name means, without a model. Unsure is an answer too: guessing would click something else.
use opendive_protocol::{Node, Op, Role, Snapshot, Source};

#[derive(Debug, PartialEq)]
pub enum Found<'a> {
    One(&'a Node),
    Several(Vec<&'a Node>),
    None,
}

pub fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut gap = false;
    for c in s.chars() {
        // "&" marks the access key in old menus, and "..." only says that a window follows
        if c.is_alphanumeric() {
            if gap && !out.is_empty() { out.push(' '); }
            gap = false;
            out.extend(c.to_lowercase());
        } else if c != '&' && c != '\'' {
            gap = true;
        }
    }
    out
}

const ROLE_WORDS: &[(&str, &[Role])] = &[
    ("button", &[Role::Button]), ("checkbox", &[Role::CheckBox]), ("check box", &[Role::CheckBox]),
    ("switch", &[Role::CheckBox, Role::Button]), ("toggle", &[Role::CheckBox, Role::Button]),
    ("field", &[Role::Edit, Role::ComboBox]), ("box", &[Role::Edit, Role::CheckBox, Role::ComboBox]), ("input", &[Role::Edit]),
    ("tab", &[Role::Tab]), ("link", &[Role::Link]), ("menu item", &[Role::MenuItem]), ("menu", &[Role::MenuItem, Role::Button]), ("option", &[Role::Radio, Role::ListItem]),
];

/// Whether this kind of control can take this action at all.
pub fn fits(op: Op, n: &Node) -> bool {
    match op {
        Op::SetValue | Op::TypeText => matches!(n.role, Role::Edit | Role::ComboBox | Role::Document | Role::Slider),
        Op::Toggle => n.on.is_some() || matches!(n.role, Role::CheckBox | Role::Radio | Role::Button),
        Op::Select => !matches!(n.role, Role::Window | Role::Pane | Role::Text) || n.source == Source::Ocr,
        // drawn text can be clicked; a caption the app itself calls a text usually does nothing
        Op::Click | Op::DoubleClick => n.role.actionable() || n.source == Source::Ocr,
        Op::RightClick | Op::Drag => !matches!(n.role, Role::Window) || n.source == Source::Ocr,
        _ => true,
    }
}

/// At most one letter too many, too few or different.
fn nearly(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len().abs_diff(b.len()) > 1 || a.len().min(b.len()) < 5 { return false; }
    let i = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let j = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count();
    a.len().max(b.len()) <= i + j + 1
}

fn score(want: &str, name: &str) -> i32 {
    if name.is_empty() || want.is_empty() { return 0; }
    if want == name { return 100; }
    if nearly(want, name) { return 84; }
    let (w, n): (Vec<&str>, Vec<&str>) = (want.split(' ').collect(), name.split(' ').collect());
    let long = (n.len() as i32 - w.len() as i32).clamp(0, 20);
    if n.len() > w.len() && n[..w.len()] == w[..] { return 80 - long; }
    if w.iter().all(|x| n.contains(x)) { return 66 - long; }
    0
}

pub fn find<'a>(snap: &'a Snapshot, name: &str, op: Op) -> Found<'a> {
    let whole = plain(name);
    let whole = whole.strip_prefix("the ").unwrap_or(&whole).to_string();
    let (mut short, mut roles): (&str, &[Role]) = (&whole, &[]);
    for (word, r) in ROLE_WORDS {
        if let Some(rest) = whole.strip_suffix(word).and_then(|x| x.strip_suffix(' ')) {
            (short, roles) = (rest, r);
            break;
        }
    }
    let mut hits: Vec<(i32, &Node)> = Vec::new();
    for n in snap.nodes.iter().filter(|n| fits(op, n)) {
        let called = plain(&n.name);
        let mut s = score(&whole, &called);
        if short.len() != whole.len() {
            let t = score(short, &called);
            if t > 0 { s = s.max(t - 4 + if roles.contains(&n.role) { 8 } else { 0 }); }
        }
        if s < 45 { continue; }
        if !n.enabled { s -= 25; }
        if n.source == Source::Native { s += 3; }
        hits.push((s, n));
    }
    hits.sort_by_key(|(s, _)| -s);
    let Some(&(best, first)) = hits.first() else { return Found::None };
    let close: Vec<&Node> = hits.iter().filter(|(s, _)| best - s < 6).map(|(_, n)| *n).collect();
    // The same thing described twice, such as an item and the text in it, is one thing.
    if close.iter().all(|n| { let (x, y) = n.rect.center(); first.rect.contains(x, y) || { let (a, b) = first.rect.center(); n.rect.contains(a, b) } }) {
        return Found::One(close.iter().min_by_key(|n| !n.role.actionable()).unwrap());
    }
    Found::Several(close)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fake::{node, snap};
    fn name(f: Found) -> String {
        match f { Found::One(n) => n.name.clone(), Found::Several(l) => format!("several {}", l.len()), Found::None => "none".into() }
    }
    #[test]
    fn finds_what_is_meant_and_admits_doubt() {
        let mut nodes = vec![node(1, Role::Button, "&Save"), node(2, Role::Button, "Save As..."), node(3, Role::Edit, "Search settings"), node(4, Role::CheckBox, "Dark mode"),
            node(5, Role::Button, "Delete"), node(6, Role::Button, "Delete"), node(7, Role::Text, "Settings"), node(8, Role::Tab, "Settings")];
        for (i, n) in nodes.iter_mut().enumerate() { n.rect.y = i as i32 * 40; }
        let s = snap("app", nodes);
        assert_eq!(name(find(&s, "save", Op::Click)), "&Save");
        assert_eq!(name(find(&s, "the Save button", Op::Click)), "&Save");
        assert_eq!(name(find(&s, "save as", Op::Click)), "Save As...");
        assert_eq!(name(find(&s, "search", Op::SetValue)), "Search settings");
        assert_eq!(name(find(&s, "search settings field", Op::TypeText)), "Search settings");
        assert_eq!(name(find(&s, "dark mod", Op::Toggle)), "Dark mode");
        assert_eq!(name(find(&s, "delete", Op::Click)), "several 2");
        assert_eq!(name(find(&s, "settings", Op::Click)), "Settings");
        assert_eq!(name(find(&s, "sav", Op::Click)), "none");
        assert_eq!(name(find(&s, "print", Op::Click)), "none");
    }
}
