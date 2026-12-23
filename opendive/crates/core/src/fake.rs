//! A made-up screen, so that the loop can be tested without a desktop and without waiting.
use crate::{gate::{Gate, Permit, Why}, Fault, Platform, Receipt, Res};
use opendive_protocol::*;

pub fn node(id: u32, role: Role, name: &str) -> Node {
    Node { id, key: format!("k{id}"), role, name: name.into(), value: None, on: None, enabled: true, focused: false, secret: false,
        rect: Rect { x: 0, y: id as i32 * 40, w: 100, h: 30 }, source: Source::Native }
}
pub fn snap(app: &str, nodes: Vec<Node>) -> Snapshot {
    Snapshot { revision: 1, at_us: 0, window: WindowRef { handle: 1, pid: 10, app: app.into(), title: app.into() }, rect: Rect { x: 0, y: 0, w: 800, h: 600 }, nodes }
}
type Reaction = Box<dyn FnMut(&mut Snapshot, &Node, Op, Option<&str>)>;
pub struct FakeScreen {
    pub now: Snapshot,
    /// everything that was sent to the "system", in order
    pub sent: Vec<String>,
    pub react: Reaction,
    pub looks: u32,
    /// stops the task after so many actions, as a person would
    pub stop_after: Option<(usize, Gate)>,
    /// what appears after so many looks
    pub later: Vec<(u32, Node)>,
    /// changes the screen by itself, by the number of the look
    pub drift: Box<dyn FnMut(u32, &mut Snapshot)>,
}
impl FakeScreen {
    pub fn new(now: Snapshot) -> Self {
        FakeScreen { now, sent: vec![], react: Box::new(|_, _, _, _| {}), looks: 0, stop_after: None, later: vec![], drift: Box::new(|_, _| {}) }
    }
    fn send(&mut self, what: String, permit: &Permit) -> Res<Receipt> {
        permit.pass()?;
        self.sent.push(what);
        if let Some((n, gate)) = &self.stop_after { if self.sent.len() >= *n { gate.stop(Why::Takeover); } }
        Ok(Receipt { how: "fake", dispatch_us: 1 })
    }
}
impl Platform for FakeScreen {
    fn observe(&mut self) -> Res<Snapshot> {
        self.looks += 1;
        let looks = self.looks;
        let (due, wait): (Vec<_>, Vec<_>) = std::mem::take(&mut self.later).into_iter().partition(|(at, _)| *at <= looks);
        self.later = wait;
        self.now.nodes.extend(due.into_iter().map(|d| d.1));
        (self.drift)(looks, &mut self.now);
        Ok(self.now.clone())
    }
    fn read(&mut self, node: &Node) -> Res<Node> {
        self.now.nodes.iter().find(|n| n.key == node.key).cloned().ok_or(Fault::Stale("It is gone.".into()))
    }
    fn act(&mut self, _window: i64, node: &Node, op: Op, value: Option<&str>, permit: &Permit) -> Res<Receipt> {
        let r = self.send(format!("{op:?} {}{}", node.name, value.map(|v| format!(" = {v}")).unwrap_or_default()), permit)?;
        if let Some(n) = self.now.nodes.iter_mut().find(|n| n.key == node.key) {
            match op { Op::SetValue => n.value = value.map(Into::into), Op::Toggle => n.on = n.on.map(|x| !x), _ => {} }
        }
        (self.react)(&mut self.now, node, op, value);
        Ok(r)
    }
    fn keys(&mut self, _w: i64, chord: &str, permit: &Permit) -> Res<Receipt> { self.send(format!("keys {chord}"), permit) }
    fn text(&mut self, _w: i64, text: &str, permit: &Permit) -> Res<Receipt> { self.send(format!("text {text}"), permit) }
    fn open_app(&mut self, name: &str, permit: &Permit) -> Res<Receipt> {
        let r = self.send(format!("open {name}"), permit)?;
        self.now.window = WindowRef { handle: 2, pid: 11, app: name.to_lowercase(), title: name.into() };
        Ok(r)
    }
    fn arrived(&mut self, now: &Snapshot, name: &str) -> bool { crate::matcher::plain(&now.window.title) == crate::matcher::plain(name) }
    fn focus_window(&mut self, name: &str, permit: &Permit) -> Res<Receipt> { self.open_app(name, permit) }
    fn open_url(&mut self, url: &str, permit: &Permit) -> Res<Receipt> {
        let r = self.send(format!("web {url}"), permit)?;
        self.now.window = WindowRef { handle: 3, pid: 12, app: "browser".into(), title: url.into() };
        Ok(r)
    }
    fn window(&mut self, _w: i64, how: &str, permit: &Permit) -> Res<Receipt> { let r = self.send(format!("window {how}"), permit)?; self.now.window.title += how; Ok(r) }
    fn drag(&mut self, _w: i64, from: &Node, to: &Node, permit: &Permit) -> Res<Receipt> { let r = self.send(format!("drag {} to {}", from.name, to.name), permit)?; self.now.window.title += "."; Ok(r) }
    fn wait_change(&mut self, _ms: u64) -> bool { false }
}
