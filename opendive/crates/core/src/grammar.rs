//! Requests that say plainly what to do need no model. Anything else is left to one as a whole: half understood is worse.
use opendive_protocol::{Op, Step};

const KEYS: &[&str] = &["enter", "tab", "esc", "escape", "space", "backspace", "delete", "home", "end", "pageup", "pagedown", "up", "down", "left", "right", "insert",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
    "volumeup", "volumedown", "mute", "playpause", "nexttrack", "previoustrack", "printscreen"];
const MODS: &[&str] = &["ctrl", "control", "alt", "shift", "win", "windows"];

/// Places people name as if they were programs. A program that is installed under that name comes first.
const SITES: &[(&str, &str)] = &[("youtube", "https://www.youtube.com"), ("google", "https://www.google.com"), ("gmail", "https://mail.google.com"), ("google maps", "https://www.google.com/maps"), ("google drive", "https://drive.google.com"),
    ("google docs", "https://docs.google.com"), ("google calendar", "https://calendar.google.com"), ("github", "https://github.com"), ("whatsapp web", "https://web.whatsapp.com"), ("whatsapp", "https://web.whatsapp.com"), ("instagram", "https://www.instagram.com"),
    ("facebook", "https://www.facebook.com"), ("twitter", "https://x.com"), ("x", "https://x.com"), ("reddit", "https://www.reddit.com"), ("linkedin", "https://www.linkedin.com"), ("netflix", "https://www.netflix.com"), ("spotify", "https://open.spotify.com"),
    ("amazon", "https://www.amazon.com"), ("wikipedia", "https://www.wikipedia.org"), ("chatgpt", "https://chatgpt.com"), ("claude", "https://claude.ai"), ("gemini", "https://gemini.google.com"), ("notion", "https://www.notion.so"), ("figma", "https://www.figma.com")];
pub fn site(name: &str) -> Option<&'static str> {
    let n = crate::matcher::plain(name);
    SITES.iter().find(|(s, _)| *s == n).map(|(_, u)| *u)
}
/// The host of an address that may be opened: https (or http, which is raised to it), no sign-in inside, a real name.
pub fn host(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    let host = rest.split(['/', '?', '#']).next()?.to_lowercase();
    let good = host.contains('.') && host.len() < 254 && url.len() <= 2000 && !url.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '"' | '<' | '>' | '\\' | '^' | '`' | '{' | '|' | '}'))
        && host.split('.').all(|p| !p.is_empty() && !p.starts_with('-') && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
    good.then_some(host)
}
/// "youtube.com/feed" as an address. A name like "notes.txt" is none: the ending has to be one of the usual ones.
pub fn address(s: &str) -> Option<String> {
    let s = bare(s);
    if s.contains(' ') { return None }
    let lower = s.to_ascii_lowercase();
    let (rest, sure) = if lower.starts_with("https://") { (&s[8..], true) } else if lower.starts_with("http://") { (&s[7..], true) } else { (s, false) };
    let url = format!("https://{rest}");
    let host = host(&url)?;
    let end = host.rsplit('.').next()?;
    (sure || host.starts_with("www.") || matches!(end, "com" | "org" | "net" | "io" | "ai" | "dev" | "app" | "in" | "uk" | "de" | "fr" | "es" | "pl" | "eu" | "edu" | "gov" | "tv" | "co" | "so" | "me" | "ca" | "au" | "us" | "xyz" | "info")).then_some(url)
}
fn asked(s: &str) -> String {
    let mut out = String::new();
    for b in s.trim().bytes() { match b { b' ' => out.push('+'), b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' => out.push(b as char), _ => out += &format!("%{b:02X}") } }
    out
}
/// "Shift + Ctrl + S" as "ctrl+shift+s", or nothing when it is no key. There is one spelling for each: the rules compare it.
pub fn chord(s: &str) -> Option<String> {
    let lower = s.trim().to_lowercase();
    let lower = lower.strip_suffix(" key").unwrap_or(&lower).replace("page up", "pageup").replace("page down", "pagedown").replace("print screen", "printscreen");
    // said aloud there is no plus: "control shift S"
    let words: Vec<&str> = lower.split_whitespace().collect();
    let lower = if !lower.contains('+') && words.len() > 1 && words[..words.len() - 1].iter().all(|w| MODS.contains(w)) { words.join("+") } else { lower };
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
    // what people say around a request
    let mut s = s;
    while let Some(x) = after(s, &["please", "now", "okay", "ok", "hey", "um", "uh", "so", "just", "and", "then", "can you", "could you", "would you", "i want you to", "i need you to", "go ahead and", "okay,", "ok,", "hey,", "um,", "uh,", "please,"]) { s = x }
    let s = s.strip_suffix(" please").or(s.strip_suffix(", please")).or(s.strip_suffix(" for me")).unwrap_or(s).trim_end_matches(',');
    if let Some(step) = said(s) { return Some(step) }
    if let Some(x) = after(s, &["go to", "open", "visit", "browse to", "open the website", "open the site"]) { if let Some(u) = address(x) { return Some(Step::new(Op::OpenUrl).with(&u)) } }
    if let Some(x) = after(s, &["go to", "visit"]) { if let Some(u) = site(x) { return Some(Step::new(Op::OpenUrl).with(u)) } }
    if let Some(x) = after(s, &["search youtube for", "search on youtube for"]) { return Some(Step::new(Op::OpenUrl).with(&format!("https://www.youtube.com/results?search_query={}", asked(bare(x))))) }
    if let Some(x) = after(s, &["search for", "play", "find"]) { if let Some(x) = x.strip_suffix(" on youtube").or(x.strip_suffix(" on YouTube")) { return Some(Step::new(Op::OpenUrl).with(&format!("https://www.youtube.com/results?search_query={}", asked(bare(x))))) } }
    if let Some(x) = after(s, &["google", "search the web for", "search google for", "search the internet for", "search online for"]) { return Some(Step::new(Op::OpenUrl).with(&format!("https://www.google.com/search?q={}", asked(bare(x))))) }
    if let Some(x) = after(s, &["double click on", "double click", "double-click on", "double-click"]) { return Some(Step::new(Op::DoubleClick).on(bare(x))) }
    if let Some(x) = after(s, &["right click on", "right click", "right-click on", "right-click"]) { return Some(Step::new(Op::RightClick).on(bare(x))) }
    if let Some(x) = after(s, &["drag"]) { for w in [" onto ", " into ", " to "] { if let Some((a, b)) = cut(x, w, true) { return (!a.is_empty() && !b.is_empty()).then(|| Step::new(Op::Drag).on(bare(a)).with(bare(b))) } } return None }
    if let Some(x) = after(s, &["open", "launch", "start"]) {
        // "open the file menu" is a click, "open the report from yesterday" needs thought
        let y = after(x, &["the"]).unwrap_or(x);
        if y.to_lowercase().ends_with(" menu") { return Some(Step::new(Op::Click).on(&y[..y.len() - 5])); }
        let y = y.strip_suffix(" app").unwrap_or(y);
        if let Some(u) = after(s, &["open"]).and(address(y)) { return Some(Step::new(Op::OpenUrl).with(&u)); }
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
        // "write a poem" asks for something that has to be made up first; "type see you at five" says the words themselves
        let first = x.split(' ').next().unwrap_or_default().to_lowercase();
        if after(s, &["type"]).is_some() && !x.starts_with(['"', '\u{201c}']) && !matches!(first.as_str(), "a" | "an" | "the" | "some" | "my" | "your" | "it" | "this" | "that" | "out" | "up" | "something" | "everything") { return Some(Step::new(Op::TypeText).with(x)); }
        return x.starts_with(['"', '\u{201c}']).then(|| Step::new(Op::TypeText).with(bare(x)));
    }
    if let Some(x) = after(s, &["press", "hit"]) {
        let x = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"].iter().position(|n| n.eq_ignore_ascii_case(x)).map(|i| ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"][i]).unwrap_or(x);
        if x.chars().count() == 1 { return Some(Step::new(Op::KeyChord).with(&x.to_lowercase())); }
        return Some(match chord(x) { Some(c) => Step::new(Op::KeyChord).with(&c), None => Step::new(Op::Click).on(bare(x)) });
    }
    if let Some(x) = after(s, &["click on", "click", "tap on", "tap"]) { return Some(Step::new(Op::Click).on(bare(x))); }
    if let Some(x) = after(s, &["select", "choose", "pick"]) { return Some(Step::new(Op::Select).on(bare(x))); }
    if let Some(x) = after(s, &["wait for"]) { return Some(Step::new(Op::WaitFor).on(bare(x))); }
    None
}
/// Short things that people say as a whole.
fn said(s: &str) -> Option<Step> {
    let key = |k: &str| Some(Step::new(Op::KeyChord).with(k));
    let window = |w: &str| Some(Step::new(Op::Window).with(w));
    let s = s.to_lowercase().replace(" the window", " window").replace(" this window", " window").replace("the volume", "volume");
    match s.trim() {
        "scroll down" | "scroll down a bit" | "scroll down a little" | "page down" => Some(Step::new(Op::Scroll).with("down")),
        "scroll up" | "scroll up a bit" | "scroll up a little" | "page up" => Some(Step::new(Op::Scroll).with("up")),
        "scroll to the top" | "go to the top" => key("ctrl+home"), "scroll to the bottom" | "go to the bottom" => key("ctrl+end"),
        "volume up" | "turn volume up" | "turn up volume" | "turn it up" | "louder" | "make it louder" => key("volumeup"),
        "volume down" | "turn volume down" | "turn down volume" | "turn it down" | "quieter" | "make it quieter" => key("volumedown"),
        "mute" | "unmute" | "mute the sound" | "unmute the sound" | "mute the computer" => key("mute"),
        "pause" | "resume" | "play music" | "pause music" | "pause the music" | "play the music" | "resume the music" | "stop the music" | "pause the video" | "play the video" => key("playpause"),
        "next song" | "next track" | "skip this song" | "skip song" | "play the next song" => key("nexttrack"), "previous song" | "previous track" | "last song" | "play the previous song" => key("previoustrack"),
        "undo" | "undo that" => key("ctrl+z"), "redo" | "redo that" => key("ctrl+y"), "copy" | "copy that" | "copy this" => key("ctrl+c"), "paste" | "paste it" | "paste that" => key("ctrl+v"), "cut" => key("ctrl+x"),
        "save" | "save it" | "save this" | "save the file" => key("ctrl+s"), "select all" | "select everything" => key("ctrl+a"),
        "go back" => key("alt+left"), "go forward" => key("alt+right"), "refresh" | "refresh the page" | "reload" | "reload the page" => key("f5"),
        "new tab" | "open a new tab" | "open new tab" => key("ctrl+t"), "close tab" | "close the tab" | "close this tab" => key("ctrl+w"), "next tab" => key("ctrl+tab"),
        "show the desktop" | "show desktop" | "minimize everything" => key("win+d"), "take a screenshot" | "take screenshot" => key("win+printscreen"),
        "minimize" | "minimise" | "minimize window" | "minimise window" => window("minimize"), "maximize" | "maximise" | "maximize window" | "maximise window" | "make window bigger" | "full screen" => window("maximize"),
        "restore window" => window("restore"), "close window" | "close it" | "close this" | "close this app" | "close this program" => window("close"),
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
    for word in [", and ", " and ", ", ", ". ", "? "] {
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
        assert_eq!(parse("Hey, can you open notepad, then type see you at five."), Some(vec![s(Op::OpenApp).with("notepad"), s(Op::TypeText).with("see you at five")]));
        assert_eq!(parse("Open Notepad. Type hello. Press enter."), Some(vec![s(Op::OpenApp).with("Notepad"), s(Op::TypeText).with("hello"), s(Op::KeyChord).with("enter")]));
        assert_eq!(parse("type see you. Thanks"), Some(vec![s(Op::TypeText).with("see you. Thanks")]));
        assert_eq!(parse("Press control shift S"), Some(vec![s(Op::KeyChord).with("ctrl+shift+s")]));
        assert_eq!(parse("Press seven"), Some(vec![s(Op::KeyChord).with("7")]));
        assert_eq!(parse("Turn the volume up, please."), Some(vec![s(Op::KeyChord).with("volumeup")]));
        assert_eq!(parse("go to youtube.com"), Some(vec![s(Op::OpenUrl).with("https://youtube.com")]));
        assert_eq!(parse("google weather in Pune & Goa"), Some(vec![s(Op::OpenUrl).with("https://www.google.com/search?q=weather+in+Pune+%26+Goa")]));
        assert_eq!(parse("search youtube for lo-fi"), Some(vec![s(Op::OpenUrl).with("https://www.youtube.com/results?search_query=lo-fi")]));
        assert_eq!(parse("right click Notes then drag Notes to Archive"), Some(vec![s(Op::RightClick).on("Notes"), s(Op::Drag).on("Notes").with("Archive")]));
        assert_eq!(parse("maximize this window"), Some(vec![s(Op::Window).with("maximize")]));
        assert_eq!(parse("open the File menu"), Some(vec![s(Op::Click).on("File")]));
    }
    #[test]
    fn leaves_the_rest_to_a_model() {
        for g in ["write a poem about rain", "type a poem about rain", "play the song that Anna likes", "type hello in the box", "make the text bigger", "open notepad and write a short letter to my landlord", "", "find the cheapest flight", "open the report that Anna sent me last week"] {
            assert_eq!(parse(g), None, "{g}");
        }
    }
    #[test]
    fn addresses() {
        assert_eq!(address("GitHub.com/a?b=1"), Some("https://GitHub.com/a?b=1".into()));
        assert_eq!(address("http://example.org"), Some("https://example.org".into()));
        for x in ["notes.txt", "file:///c:/x", "https://a:b@c.com", "javascript:alert(1)", "https://localhost", "https://a.com/\"x", "report", "https://a..com", "ms-settings:x.com"] { assert_eq!(address(x), None, "{x}"); }
        assert!(site("You Tube").is_none() && site("YouTube").is_some());
    }
    #[test]
    fn keys() {
        assert_eq!(chord("Control+Shift+Esc"), Some("ctrl+shift+esc".into()));
        assert_eq!(chord("shift+ctrl+enter"), Some("ctrl+shift+enter".into()));
        for x in ["a", "ok", "ctrl+", "foo+a", "", "ctrl+ctrl+enter", "ctrl+control+enter"] { assert_eq!(chord(x), None, "{x}"); }
    }
}
