//! Requests that say plainly what to do need no model. Anything else is left to one as a whole: half understood is worse.
use opendive_protocol::{Op, Step};

const KEYS: &[&str] = &["enter", "tab", "esc", "escape", "space", "backspace", "delete", "home", "end", "pageup", "pagedown", "up", "down", "left", "right", "insert",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12"];
const MODS: &[&str] = &["ctrl", "control", "alt", "shift", "win", "windows"];

/// "Shift + Ctrl + S" as "ctrl+shift+s", or nothing when it is no key. There is one spelling for each: the rules compare it.
pub fn chord(s: &str) -> Option<String> {
    let lower = s.trim().to_lowercase();
    let lower = lower.strip_suffix(" key").unwrap_or(&lower).replace("page up", "pageup").replace("page down", "pagedown");
    let parts: Vec<&str> = lower.split('+').map(str::trim).collect();
    let (last, mods) = parts.split_last()?;
    if !mods.iter().all(|m| MODS.contains(m)) { return None; }
    let single = last.chars().count() == 1 && !mods.is_empty();
    if !single && !KEYS.contains(last) { return None; }
    let held: Vec<&str> = mods.iter().map(|m| match *m { "control" => "ctrl", "windows" => "win", x => x }).collect();
    let mut out: Vec<&str> = ["ctrl", "alt", "shift", "win"].into_iter().filter(|m| held.contains(m)).collect();
    if out.len() != held.len() { return None; }
    out.push(if *last == "escape" { "esc" } else { last });
    Some(out.join("+"))
}

fn after<'a>(s: &'a str, words: &[&str]) -> Option<&'a str> {
    words.iter().find_map(|w| {
        let head = s.get(..w.len())?;
        let rest = s.get(w.len()..)?;
        (head.eq_ignore_ascii_case(w) && rest.starts_with(' ')).then(|| rest.trim())
    }).filter(|r| !r.is_empty())
}
fn bare(s: &str) -> &str {
    let s = s.trim().trim_end_matches(['.', '!']);
    for (a, b) in [('"', '"'), ('\u{201c}', '\u{201d}'), ('\'', '\'')] {
        if s.len() > 1 && s.starts_with(a) && s.ends_with(b) { return &s[a.len_utf8()..s.len() - b.len_utf8()]; }
    }
    s
}
/// Cuts at a word outside of quotes; `last` takes the last place where it fits.
fn cut<'a>(s: &'a str, word: &str, last: bool) -> Option<(&'a str, &'a str)> {
    let lower = s.to_ascii_lowercase();
    let mut quoted = false;
    let mut found = None;
    for (i, c) in lower.char_indices() {
        if matches!(c, '"' | '\u{201c}' | '\u{201d}') { quoted = !quoted; }
        if !quoted && lower[i..].starts_with(word) { found = Some(i); if !last { break; } }
    }
    found.map(|i| (s[..i].trim(), s[i + word.len()..].trim()))
}

fn clause(s: &str) -> Option<Step> {
    let s = s.trim().trim_end_matches(['.', '!']);
    let s = after(s, &["please", "now"]).unwrap_or(s);
    if let Some(x) = after(s, &["open", "launch", "start"]) {
        // "open the file menu" is a click, "open the report from yesterday" needs thought
        let y = after(x, &["the"]).unwrap_or(x);
        if y.to_lowercase().ends_with(" menu") { return Some(Step::new(Op::Click).on(&y[..y.len() - 5])); }
        let y = y.strip_suffix(" app").unwrap_or(y);
        return (x == y || y.len() < x.len()).then_some(y).filter(|y| y.split(' ').count() <= 4).map(|y| Step::new(Op::OpenApp).with(bare(y)));
    }
    if let Some(x) = after(s, &["switch to", "focus"]) { return Some(Step::new(Op::FocusWindow).with(bare(x))); }
    if let Some(x) = after(s, &["turn on", "enable", "check", "tick"]) { return Some(Step::new(Op::Toggle).on(bare(x)).with("on")); }
    if let Some(x) = after(s, &["turn off", "disable", "uncheck", "untick"]) { return Some(Step::new(Op::Toggle).on(bare(x)).with("off")); }
    if let Some(x) = after(s, &["set"]) {
        let (name, value) = cut(x, " to ", false)?;
        return Some(Step::new(Op::SetValue).on(bare(name)).with(bare(value)));
    }
    if let Some(x) = after(s, &["type", "write", "enter"]) {
        for word in [" into ", " in "] {
            if let Some((v, t)) = cut(x, word, true) {
                let quoted = x.starts_with(['"', '\u{201c}']);
                // without quotes "in" may belong to the text itself
                if quoted || word == " into " { return Some(Step::new(Op::SetValue).on(bare(t)).with(bare(v))); }
                return None;
            }
        }
        // "write a poem" asks for something that has to be made up first
        return x.starts_with(['"', '\u{201c}']).then(|| Step::new(Op::TypeText).with(bare(x)));
    }
    if let Some(x) = after(s, &["press", "hit"]) {
        if x.chars().count() == 1 { return Some(Step::new(Op::KeyChord).with(&x.to_lowercase())); }
        return Some(match chord(x) { Some(c) => Step::new(Op::KeyChord).with(&c), None => Step::new(Op::Click).on(bare(x)) });
    }
    if let Some(x) = after(s, &["click on", "click", "tap on", "tap"]) { return Some(Step::new(Op::Click).on(bare(x))); }
    if let Some(x) = after(s, &["select", "choose", "pick"]) { return Some(Step::new(Op::Select).on(bare(x))); }
    if let Some(x) = after(s, &["wait for"]) { return Some(Step::new(Op::WaitFor).on(bare(x))); }
    match s.to_lowercase().as_str() {
        "scroll down" => Some(Step::new(Op::Scroll).with("down")),
        "scroll up" => Some(Step::new(Op::Scroll).with("up")),
        _ => None,
    }
}

pub fn parse(goal: &str) -> Option<Vec<Step>> {
    let mut rest = vec![goal.trim().to_string()];
    for word in ["\n", ";", ", and then ", " and then ", ", then ", " then "] {
        rest = rest.iter().flat_map(|part| {
            let mut out = Vec::new();
            let mut left = part.as_str();
            while let Some((a, b)) = cut(left, word, false) { out.push(a.to_string()); left = b; }
            out.push(left.to_string());
            out
        }).collect();
    }
    let mut steps = Vec::new();
    for part in rest.iter().filter(|p| !p.trim().is_empty()) { steps.extend(several(part)?); }
    (!steps.is_empty() && steps.len() <= 20).then_some(steps)
}

/// "and" and a comma part two steps only when both sides are steps: names may contain them.
fn several(s: &str) -> Option<Vec<Step>> {
    let mut places: Vec<(usize, usize)> = Vec::new();
    for word in [", and ", " and ", ", "] {
        let mut from = 0;
        while let Some((a, _)) = cut(&s[from..], word, false) {
            // `cut` trims, so the place is looked up again
            let i = from + s[from..].to_ascii_lowercase().find(word).unwrap_or(a.len());
            places.push((i, word.len()));
            from = i + word.len();
        }
    }
    places.sort_by_key(|(i, n)| (*i, std::cmp::Reverse(*n)));
    for (i, n) in places.into_iter().take(12) {
        let (a, b) = (&s[..i], &s[i + n..]);
        if a.matches('"').count() % 2 == 1 { continue; }
        if let (Some(step), Some(more)) = (clause(a), several(b)) { return Some([vec![step], more].concat()); }
    }
    clause(s).map(|x| vec![x])
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(op: Op) -> Step { Step::new(op) }
    #[test]
    fn understands_plain_requests() {
        assert_eq!(parse("Open Notepad"), Some(vec![s(Op::OpenApp).with("Notepad")]));
        assert_eq!(parse("open settings, click Bluetooth and turn off Bluetooth"), Some(vec![s(Op::OpenApp).with("settings"), s(Op::Click).on("Bluetooth"), s(Op::Toggle).on("Bluetooth").with("off")]));
        assert_eq!(parse("type \"Milk, bread and eggs\" into Title then press Ctrl + S."), Some(vec![s(Op::SetValue).on("Title").with("Milk, bread and eggs"), s(Op::KeyChord).with("ctrl+s")]));
        assert_eq!(parse("click Find and Replace"), Some(vec![s(Op::Click).on("Find and Replace")]));
        assert_eq!(parse("set Font size to 14"), Some(vec![s(Op::SetValue).on("Font size").with("14")]));
        assert_eq!(parse("press 7"), Some(vec![s(Op::KeyChord).with("7")]));
        assert_eq!(parse("press OK"), Some(vec![s(Op::Click).on("OK")]));
        assert_eq!(parse("open the File menu"), Some(vec![s(Op::Click).on("File")]));
    }
    #[test]
    fn leaves_the_rest_to_a_model() {
        for g in ["write a poem about rain", "type hello in the box", "make the text bigger", "open notepad and write a short letter to my landlord", "", "find the cheapest flight", "open the report that Anna sent me last week"] {
            assert_eq!(parse(g), None, "{g}");
        }
    }
    #[test]
    fn keys() {
        assert_eq!(chord("Control+Shift+Esc"), Some("ctrl+shift+esc".into()));
        assert_eq!(chord("shift+ctrl+enter"), Some("ctrl+shift+enter".into()));
        for x in ["a", "ok", "ctrl+", "foo+a", "", "ctrl+ctrl+enter", "ctrl+control+enter"] { assert_eq!(chord(x), None, "{x}"); }
    }
}
