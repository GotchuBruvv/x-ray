//! Ways that worked before. They name controls and never places, and each step is checked again when it is used.
use opendive_protocol::{Op, Role, Step, Target};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Recipe {
    /// the request with quoted texts replaced by {1}, {2}
    pub goal: String,
    /// the program it began in; None when it opens one itself
    pub app: Option<String>,
    pub steps: Vec<Step>,
    pub worked: u32,
    pub failed: u32,
}
pub struct Book {
    file: Option<PathBuf>,
    pub list: Vec<Recipe>,
}

fn template(goal: &str) -> (String, Vec<String>) {
    let (mut out, mut held, mut rest) = (String::new(), Vec::new(), goal.trim());
    while let Some(i) = rest.find('"') {
        let Some(j) = rest[i + 1..].find('"') else { break };
        held.push(rest[i + 1..i + 1 + j].to_string());
        out += &rest[..i]; out += &format!("{{{}}}", held.len());
        rest = &rest[i + j + 2..];
    }
    out += rest;
    (out.trim_end_matches(['.', '!']).split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase(), held)
}
impl Book {
    pub fn open(file: Option<PathBuf>) -> Self {
        let list = file.as_ref().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Book { file, list }
    }
    fn save(&self) {
        let Some(f) = &self.file else { return };
        let tmp = f.with_extension("tmp");
        if serde_json::to_vec(&self.list).ok().and_then(|b| std::fs::write(&tmp, b).ok()).is_some() { let _ = std::fs::rename(tmp, f); }
    }
    pub fn find(&self, goal: &str, app: &str) -> Option<Vec<Step>> {
        let (t, held) = template(goal);
        let r = self.list.iter().find(|r| r.goal == t && r.failed <= r.worked && r.app.as_deref().is_none_or(|a| a == app))?;
        Some(r.steps.iter().cloned().map(|mut s| {
            // in one pass, so that a text which itself looks like {2} stays as it is
            if let Some(v) = &s.value { if let Some(k) = v.strip_prefix('{').and_then(|x| x.strip_suffix('}')).and_then(|x| x.parse::<usize>().ok()) { if let Some(h) = held.get(k.wrapping_sub(1)) { s.value = Some(h.clone()) } } }
            s
        }).collect())
    }
    /// Keeps a way that a model found, when every step was proven and nothing in it is private or heavy.
    pub fn learn(&mut self, goal: &str, app: &str, done: &[(Step, Option<(Role, String)>)]) -> bool {
        let (goal, held) = template(goal);
        let mut steps = Vec::new();
        for (s, on) in done {
            let mut s = s.clone();
            if matches!(s.op, Op::RequestUser | Op::Drag | Op::OpenUrl) { return false }
            if s.target.is_some() {
                let Some((role, name)) = on else { return false };
                if name.trim().is_empty() || name.len() > 80 || crate::policy::heavy(name) { return false }
                let _ = role;
                s.target = Some(Target::Name(name.clone()));
            }
            if matches!(s.op, Op::SetValue | Op::TypeText) {
                // a text is kept only as a gap to fill: it could be personal, and a made-up one would never fit again
                let Some(k) = held.iter().position(|h| Some(h) == s.value.as_ref()) else { return false };
                s.value = Some(format!("{{{}}}", k + 1));
            }
            steps.push(s);
        }
        if steps.is_empty() { return false }
        let app = (steps[0].op != Op::OpenApp).then(|| app.to_string());
        self.list.retain(|r| !(r.goal == goal && r.app == app));
        self.list.push(Recipe { goal, app, steps, worked: 1, failed: 0 });
        if self.list.len() > 200 { self.list.remove(0); }
        self.save();
        true
    }
    pub fn used(&mut self, goal: &str, app: &str, worked: bool) {
        let t = template(goal).0;
        if let Some(r) = self.list.iter_mut().find(|r| r.goal == t && r.app.as_deref().is_none_or(|a| a == app)) { if worked { r.worked += 1 } else { r.failed += 2 } }
        self.save();
    }
    pub fn clear(&mut self) { self.list.clear(); self.save(); }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_the_way_and_not_the_text() {
        let mut b = Book::open(None);
        let on = |n: &str| Some((Role::Edit, n.to_string()));
        let done = [(Step::new(Op::SetValue).on("3").with("milk"), on("New task")), (Step::new(Op::KeyChord).with("enter"), None)];
        assert!(b.learn("add \"milk\" to my list", "todo", &done));
        assert!(!serde_json::to_string(&b.list).unwrap().contains("milk"));
        let s = b.find("Add \"{2} eggs\" to my list.", "todo").unwrap();
        assert_eq!(s[0], Step::new(Op::SetValue).on("New task").with("{2} eggs"));
        assert!(b.find("add \"x\" to my list", "other").is_none());
        b.used("add \"x\" to my list", "todo", false);
        assert!(b.find("add \"x\" to my list", "todo").is_none());
        assert!(!b.learn("mail it", "app", &[(Step::new(Op::Click).on("5"), Some((Role::Button, "Send".into())))]));
        assert!(!b.learn("write a poem", "app", &[(Step::new(Op::SetValue).on("5").with("roses"), on("Text"))]));
    }
}
