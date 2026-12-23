//! One task from the request to a proven result: look, choose a way, check, act, prove, and only then think again.
use crate::{gate::{Gate, Permit, Why}, grammar, matcher::{find, Found}, policy::{self, Rules, Ruling}, recipes::Book, world::state_hash, Fault, PlanRequest, Planner, Platform, Receipt, Res};
use opendive_protocol::{clock::now_us, *};
use std::collections::HashSet;
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct Options {
    pub rules: Rules,
    /// shows what it would do and sends nothing
    pub dry: bool,
    /// points at each control and waits until the person has used it; opening things it does itself
    pub show: bool,
    pub show_s: u64,
    /// a pause before each action, for who wants to watch
    pub pace_ms: u64,
    /// keeps ways that a model found and that worked
    pub learn: bool,
    pub approval_s: u64,
    pub wait_ms: u64,
    /// the same for a control that a model expects: it may have made it up
    pub guess_ms: u64,
    pub still_ms: u64,
    /// how long a change is waited for after a click
    pub prove_ms: u64,
    pub model_calls: u32,
}
impl Default for Options {
    fn default() -> Self { Options { rules: Rules::default(), dry: false, show: false, show_s: 120, pace_ms: 0, learn: false, approval_s: 60, wait_ms: 6000, guess_ms: 1500, still_ms: 350, prove_ms: 700, model_calls: 8 } }
}
pub struct Runtime<P: Platform> {
    pub platform: P,
    pub planner: Option<Box<dyn Planner>>,
    pub book: Book,
    pub options: Options,
    pub gate: Gate,
    tell: Box<dyn FnMut(Event)>,
    task: u64,
    revision: u64,
    seen: u64,
    /// programs this task may touch: the one in front at its start, and those it opened
    scope: HashSet<u32>,
    patience: u64,
    goal: String,
    /// the steps come from a model and not from the person's own words
    guided: bool,
}
const CIRCLES: &str = "I am going round in circles here. Please do the next step or say it differently.";
enum End { Next, Done(String), Person(String) }
struct Run { done: Vec<(Step, Option<(Role, String)>)>, history: Vec<String>, unproven: usize, usage: ModelUse }

impl<P: Platform> Runtime<P> {
    pub fn new(platform: P, gate: Gate, tell: Box<dyn FnMut(Event)>) -> Self {
        Runtime { platform, planner: None, book: Book::open(None), options: Options::default(), gate, tell, task: 0, revision: 0, seen: 0, scope: HashSet::new(), patience: 0, goal: String::new(), guided: false }
    }
    fn say(&mut self, e: Event) { (self.tell)(e) }

    pub fn look(&mut self) -> Res<Snapshot> {
        let at = now_us();
        // a window that closes right now is no reason to give up
        let mut s = match self.platform.observe() { Err(Fault::Stale(_)) => { self.platform.wait_change(30); self.platform.observe()? } r => r? };
        let h = state_hash(&s);
        if h != self.seen {
            self.seen = h;
            self.revision += 1;
            let e = Event::Observed { task: self.task, revision: self.revision, app: s.window.app.clone(), nodes: s.nodes.len(), us: now_us() - at };
            self.say(e);
        }
        s.revision = self.revision;
        Ok(s)
    }

    pub fn run(&mut self, goal: &str) -> Verdict {
        let permit = self.gate.begin();
        self.run_with(goal, &permit)
    }
    /// The permit is made when the request arrives, so that a stop in between already counts.
    pub fn run_with(&mut self, goal: &str, permit: &Permit) -> Verdict {
        let start = now_us();
        self.task += 1;
        self.seen = 0;
        self.scope.clear();
        (self.goal, self.guided) = (goal.into(), false);
        self.platform.doubt(); // nothing seen before the request counts
        self.say(Event::TaskStarted { task: self.task, goal: goal.into() });
        let mut run = Run { done: vec![], history: vec![], unproven: 0, usage: ModelUse::default() };
        let (verdict, note) = match self.solve(goal, permit, &mut run) {
            Ok(End::Person(why)) => { self.say(Event::NeedsPerson { task: self.task, why: why.clone() }); (Verdict::Unknown, why) }
            Ok(End::Done(note)) | Err((Fault::Cancelled, note)) if permit.alive() => (if run.unproven == 0 { Verdict::Verified } else { Verdict::Unknown }, note),
            Err((f, _)) if permit.alive() => (Verdict::Failed, f.to_string()),
            Ok(End::Next) if permit.alive() => (Verdict::Failed, "It did not come to an end.".into()),
            _ => (Verdict::Cancelled, match permit.why() { Why::Takeover => "You took over, so OpenDive stopped.", _ => "Stopped." }.into()),
        };
        self.say(Event::TaskDone { task: self.task, verdict, note, ms: (now_us() - start) / 1000, usage: run.usage });
        verdict
    }

    fn solve(&mut self, goal: &str, permit: &Permit, run: &mut Run) -> Result<End, (Fault, String)> {
        let first = self.look().map_err(bare)?;
        self.scope.insert(first.window.pid);
        let app = first.window.app.clone();
        let (route, plan) = match grammar::parse(goal) {
            Some(s) => (Route::Grammar, Some(s)),
            None => (Route::Recipe, self.book.find(goal, &app)),
        };
        if let Some(steps) = plan {
            self.guided = route != Route::Grammar;
            self.patience = self.options.wait_ms;
            self.say(Event::Routed { task: self.task, route, steps: steps.len() });
            match self.steps(&steps, permit, run) {
                Ok(End::Next) => { if route == Route::Recipe { self.book.used(goal, &app, run.unproven == 0); } return Ok(End::Done("Done.".into())) }
                Err((f @ (Fault::Stale(_) | Fault::Unsupported(_)), _)) if self.planner.is_some() && permit.alive() => {
                    if route == Route::Recipe { self.book.used(goal, &app, false); }
                    run.history.push(format!("failed: {f}"));
                }
                other => return other,
            }
        }
        if self.planner.is_none() { return Ok(End::Person("I do not understand this without a model. Say it step by step, for example: open Notepad, then type \"hello\". Or connect a model.".into())) }
        self.think(goal, &app, permit, run)
    }

    fn think(&mut self, goal: &str, app: &str, permit: &Permit, run: &mut Run) -> Result<End, (Fault, String)> {
        let mut tried: HashSet<(u64, String)> = HashSet::new();
        let mut wrong = 0;
        self.guided = true;
        self.patience = self.options.guess_ms.min(self.options.wait_ms);
        for _ in 0..self.options.model_calls {
            permit.pass().map_err(bare)?;
            let mut snap = self.look().map_err(bare)?;
            // Checked before the model gets to read anything of it.
            if !self.scope.contains(&snap.window.pid) { return Ok(End::Person(stranger(&snap))) }
            if let Ruling::Hand(w) | Ruling::Never(w) = policy::window(&snap.window, &self.options.rules) { return Ok(End::Person(w)) }
            // An app that describes nothing of itself is read from its pixels.
            if snap.nodes.iter().filter(|n| n.role.actionable()).count() < 3 { let more = self.platform.read_pixels(&snap); snap.nodes.extend(more); }
            let mut planner = self.planner.take().expect("checked before");
            let picture = if planner.sees() && snap.nodes.len() < 3 { self.platform.picture(snap.rect, 960) } else { None };
            // Ids count for the look they were read in: from here on the names do.
            let named = |s: &Step| {
                let mut s = s.clone();
                let long = |id: u32| snap.nodes.iter().find(|n| n.id == id).map(|n| format!("#{}{}\u{1f}{}", if snap.nodes.iter().filter(|o| o.name == n.name).count() == 1 { "1" } else { "+" }, n.key, n.name));
                if let Some(Target::Id(id)) = s.target { if let Some(n) = long(id) { s.target = Some(Target::Name(n)) } }
                if s.op == Op::Drag { if let Some(n) = s.value.as_deref().and_then(|v| v.strip_prefix('@')).and_then(|v| v.parse().ok()).and_then(long) { s.value = Some(n) } }
                s
            };
            let state = state_hash(&snap);
            let (mut begun, mut end, mut circles) = (0, None, false);
            let history = run.history.clone();
            let show = self.options.show;
            let answer = planner.plan(&PlanRequest { goal, snapshot: &snap, history: &history, picture }, permit, &mut |s| {
                if show { return true } // the person takes their time, and the answer is not kept waiting for that
                if matches!(s.op, Op::Done | Op::RequestUser) || end.is_some() || begun >= 5 { return false }
                // The same beginning in the same state would only end the same way again.
                if begun == 0 && !tried.insert((state, serde_json::to_string(s).unwrap_or_default())) { circles = true; return false }
                let r = self.steps(&[named(s)], permit, run);
                begun += 1;
                if !matches!(r, Ok(End::Next)) { end = Some(r) }
                end.is_none()
            });
            self.planner = Some(planner);
            permit.pass().map_err(bare)?;
            if circles { return Ok(End::Person(CIRCLES.into())) }
            let (steps, u) = match answer {
                Ok(x) => x,
                Err(Fault::Unsupported(w)) if wrong == 0 && begun == 0 => { wrong += 1; run.usage.calls += 1; run.history.push(format!("your last answer was not usable: {w}")); continue }
                // what was whole is done already; the rest is asked for again
                Err(Fault::Unsupported(_)) if begun > 0 => (vec![], ModelUse { calls: 1, ..Default::default() }),
                Err(f) => return Err(bare(f)),
            };
            run.usage.calls += u.calls; run.usage.prompt_tokens += u.prompt_tokens; run.usage.output_tokens += u.output_tokens; run.usage.ms += u.ms;
            run.usage.cached_tokens = match (run.usage.cached_tokens, u.cached_tokens) { (None, x) | (x, None) => x, (Some(a), Some(b)) => Some(a + b) };
            self.say(Event::ModelAnswered { task: self.task, usage: u });
            self.say(Event::Routed { task: self.task, route: Route::Model, steps: steps.len().max(begun) });
            if begun == 0 && steps.first().is_some_and(|s| !matches!(s.op, Op::Done | Op::RequestUser)) && !tried.insert((state, serde_json::to_string(&steps[0]).unwrap_or_default())) { return Ok(End::Person(CIRCLES.into())) }
            let result = match end { Some(r) => r, None => self.steps(&steps.iter().skip(begun).map(named).collect::<Vec<_>>(), permit, run) };
            match result {
                Ok(End::Done(note)) => {
                    if self.options.learn && run.unproven == 0 && !self.options.dry && !self.options.show { self.book.learn(goal, app, &run.done); }
                    return Ok(End::Done(note));
                }
                Ok(End::Next) => {}
                Err((f @ (Fault::Stale(_) | Fault::Unsupported(_) | Fault::Failed(_)), _)) if permit.alive() => run.history.push(format!("failed: {f}")),
                other => return other,
            }
        }
        Ok(End::Person("This took too many tries. Please do the next step or say it differently.".into()))
    }

    fn steps(&mut self, steps: &[Step], permit: &Permit, run: &mut Run) -> Result<End, (Fault, String)> {
        for (i, s) in steps.iter().enumerate() {
            match s.op {
                Op::Done => return Ok(End::Done(s.value.clone().filter(|v| !v.is_empty()).unwrap_or("Done.".into()))),
                Op::RequestUser => return Ok(End::Person(s.value.clone().unwrap_or_default())),
                _ => {}
            }
            if let End::Person(w) = self.step(i, s, permit, run).map_err(bare)? { return Ok(End::Person(w)) }
        }
        Ok(End::Next)
    }

    /// Looks until the control is there. The next step waiting for its control is also the proof of the one before.
    fn resolve(&mut self, s: &Step, permit: &Permit) -> Res<(Snapshot, Option<Node>)> {
        let Some(target) = &s.target else { return Ok((self.look()?, None)) };
        let until = now_us() + self.patience * 1000;
        let mut pixels = false;
        // A model can make up a control. While nothing moves on the screen, none is coming.
        let guess = self.patience < self.options.wait_ms;
        let mut moved = now_us();
        loop {
            permit.pass()?;
            let mut snap = self.look()?;
            if pixels { let more = self.platform.read_pixels(&snap); snap.nodes.extend(more); }
            let (key, name) = match target {
                Target::Name(n) => n.strip_prefix('#').and_then(|x| x.split_once('\u{1f}')).filter(|(k, _)| k.len() > 1).map_or((None, n.as_str()), |(k, n)| (Some(k), n)),
                Target::Id(_) => return Err(Fault::Stale("The control is not on the list any more.".into())),
            };
            if let Some(k) = key {
                // A control that was pointed at is this very one. Only when its name was the only one of its kind, and still
                // is, may it have been drawn anew under another key.
                let same: Vec<&Node> = snap.nodes.iter().filter(|n| n.name == name).collect();
                let hit = same.iter().find(|n| n.key == k[1..]).or(if k.starts_with('1') && same.len() == 1 { same.first() } else { None }).map(|n| (*n).clone());
                if let Some(n) = hit {
                    if !crate::matcher::fits(s.op, &n) { return Err(Fault::Unsupported(format!("\"{name}\" cannot take this."))) }
                    if n.enabled { return Ok((snap, Some(n))) }
                }
            } else {
                match find(&snap, name, s.op) {
                    Found::One(n) if n.enabled => { let n = n.clone(); return Ok((snap, Some(n))) }
                    Found::Several(l) => return Err(Fault::Unsupported(format!("There are {} things called \"{name}\". Say which one.", l.len()))),
                    _ => {}
                }
            }
            let left = until.saturating_sub(now_us()) / 1000;
            if left == 0 || (pixels && s.op != Op::WaitFor && left < self.patience / 2) { return Err(Fault::Stale(format!("I cannot find \"{name}\" in {}.", snap.window.title))) }
            // Pixels are read only when the app itself had a moment to show the control and did not.
            let told = self.platform.wait_change(left.min(40));
            if told { moved = now_us() } else { self.platform.doubt() }
            if guess && pixels && now_us() - moved > self.options.still_ms * 1000 { return Err(Fault::Stale(format!("there is no control called \"{name}\". If the goal is reached already, answer: done"))) }
            if until - now_us().min(until) < (self.patience * 1000).saturating_sub(if guess { 150_000 } else { 300_000 }) { pixels = true }
        }
    }

    fn step(&mut self, i: usize, s: &Step, permit: &Permit, run: &mut Run) -> Res<End> {
        let t0 = now_us();
        let mut at_site = None;
        if s.op == Op::OpenApp && !self.options.dry {
            // "open YouTube" means the website where no such program is installed
            if let Some(u) = s.value.as_deref().and_then(grammar::site) { if matches!(self.platform.known_as(s.op, s.value.as_deref().unwrap_or_default()), Err(Fault::Unsupported(_))) { at_site = Some(Step::new(Op::OpenUrl).with(u)) } }
        }
        let s = at_site.as_ref().unwrap_or(s);
        if self.options.pace_ms > 0 && !matches!(s.op, Op::WaitFor | Op::ReadState) {
            // The pause comes before anything is decided, so that no decision grows old in it.
            if let (_, Some(n)) = self.resolve(s, permit)? { self.platform.point(n.rect); }
            let until = now_us() + self.options.pace_ms * 1000;
            while now_us() < until { permit.pass()?; std::thread::sleep(Duration::from_millis(15)); }
            self.platform.doubt();
        }
        let (before, node, mut other) = self.both(s, permit)?;
        let resolve_us = now_us() - t0;
        let outside = matches!(s.op, Op::OpenApp | Op::FocusWindow | Op::OpenUrl);
        if !outside && !self.scope.contains(&before.window.pid) {
            return Ok(End::Person(stranger(&before)));
        }
        let showing = self.options.show && node.is_some() | matches!(s.op, Op::KeyChord | Op::TypeText);
        // what the person is to type has to be told; it goes to nobody else
        let text = match (&s.op, showing) { (Op::SetValue, true) => format!("Write \"{}\" in {}", s.value.as_deref().unwrap_or_default(), node.as_ref().map_or("", |n| &n.name)), (Op::TypeText, true) => format!("Type \"{}\"", s.value.as_deref().unwrap_or_default()), _ => describe(s, node.as_ref()) };
        self.say(Event::Acting { task: self.task, step: i, text: text.clone(), rect: node.as_ref().map(|n| n.rect) });
        let mut node = node;
        if outside && !self.options.dry {
            let names = self.platform.known_as(s.op, s.value.as_deref().unwrap_or_default())?;
            match policy::program(&names, &self.options.rules) { Ruling::Hand(w) => return Ok(End::Person(w)), Ruling::Never(w) => return Err(Fault::Denied(w)), _ => {} }
        }
        if showing && !self.options.dry && !matches!(s.op, Op::Scroll | Op::WaitFor | Op::ReadState) {
            if let r @ (Ruling::Hand(_) | Ruling::Never(_)) = policy::window(&before.window, &self.options.rules) { return match r { Ruling::Never(w) => Err(Fault::Denied(w)), Ruling::Hand(w) => Ok(End::Person(w)), _ => unreachable!() } }
            return self.show(i, s, node.as_ref(), &before, &text, resolve_us, permit, run);
        }
        match self.rule(s, node.as_ref(), other.as_ref(), &before) {
            Ruling::Go => {}
            Ruling::Hand(w) => return Ok(End::Person(w)),
            Ruling::Never(w) => return Err(Fault::Denied(w)),
            Ruling::Ask(_) if self.options.dry => {}
            Ruling::Ask(why) => {
                let id = policy::approval_id(self.task, s, node.as_ref(), &before);
                self.say(Event::ApprovalNeeded { task: self.task, approval: id.clone(), action: if s.op == Op::OpenUrl { format!("Open {}", s.value.as_deref().unwrap_or_default()) } else { text.clone() }, why, seconds: self.options.approval_s });
                if !permit.ask(&id, Duration::from_secs(self.options.approval_s))? { return Ok(End::Person("You did not allow it, so I stopped there.".into())) }
                // Time has passed. The yes was for exactly this control in this window.
                self.platform.doubt();
                let (now, again, to) = self.both(s, permit)?;
                let same_end = to.as_ref().map(|n| (&n.key, &n.name)) == other.as_ref().map(|n| (&n.key, &n.name));
                let still = self.scope.contains(&now.window.pid) || outside;
                if !still || !same_end || policy::approval_id(self.task, s, again.as_ref(), &now) != id || matches!(self.rule(s, again.as_ref(), to.as_ref(), &now), Ruling::Hand(_) | Ruling::Never(_)) { return Ok(End::Person("The window changed while you decided, so I did not do it.".into())) }
                node = again;
                other = to;
            }
        }
        if self.options.dry {
            self.say(Event::Acted { task: self.task, step: i, verdict: Verdict::Unknown, how: "dry run".into(), resolve_us, dispatch_us: 0, verify_us: 0 });
            run.unproven += 1;
            return Ok(End::Next);
        }
        let value = s.value.as_deref();
        let window = before.window.handle;
        let need = || Fault::Unsupported("Something is missing in this step.".into());
        permit.pass()?;
        let mut settled = false;
        let r = match s.op {
            Op::OpenApp => self.platform.open_app(value.ok_or_else(need)?, permit)?,
            Op::FocusWindow => self.platform.focus_window(value.ok_or_else(need)?, permit)?,
            Op::OpenUrl => self.platform.open_url(value.ok_or_else(need)?, permit)?,
            Op::Window => self.platform.window(window, value.ok_or_else(need)?, permit)?,
            Op::Drag => self.platform.drag(window, node.as_ref().ok_or_else(need)?, other.as_ref().ok_or_else(need)?, permit)?,
            Op::KeyChord if matches!(value, Some("volumeup" | "volumedown" | "mute" | "playpause" | "nexttrack" | "previoustrack" | "printscreen" | "win+printscreen")) => { settled = true; self.platform.keys(0, value.unwrap_or_default(), permit)? }
            Op::KeyChord => self.platform.keys(window, value.ok_or_else(need)?, permit)?,
            Op::TypeText => self.platform.text(window, value.ok_or_else(need)?, permit)?,
            Op::WaitFor | Op::ReadState => { settled = true; Receipt { how: "seen", dispatch_us: 0 } }
            Op::Scroll => { let n = node.clone().unwrap_or_else(|| whole(&before)); self.platform.act(window, &n, s.op, value, permit)? }
            Op::Toggle => {
                let n = node.as_ref().ok_or_else(need)?;
                let want = value != Some("off");
                if n.on == Some(want) { settled = true; Receipt { how: "was so already", dispatch_us: 0 } } else { self.platform.act(window, n, s.op, value, permit)? }
            }
            _ => self.platform.act(window, node.as_ref().ok_or_else(need)?, s.op, value, permit)?,
        };
        let t1 = now_us();
        let verdict = if settled { Verdict::Verified } else { self.prove(s, node.as_ref(), &before, permit)? };
        self.say(Event::Acted { task: self.task, step: i, verdict, how: r.how.into(), resolve_us, dispatch_us: r.dispatch_us, verify_us: now_us() - t1 });
        if verdict == Verdict::Failed { return Err(Fault::Failed(format!("{text}: it had no effect."))) }
        if verdict == Verdict::Unknown { run.unproven += 1 }
        run.history.push(format!("{text}: {}", if verdict == Verdict::Verified { "done" } else { "sent, no visible change" }));
        run.done.push((s.clone(), node.map(|n| (n.role, n.name))));
        Ok(End::Next)
    }

    /// What a step acts on, and for a drag also where it ends. Both ends come from the same look.
    fn both(&mut self, s: &Step, permit: &Permit) -> Res<(Snapshot, Option<Node>, Option<Node>)> {
        let (snap, node) = self.resolve(s, permit)?;
        if s.op != Op::Drag { return Ok((snap, node, None)) }
        let from = node.ok_or(Fault::Unsupported("Something is missing in this step.".into()))?;
        let (now, to) = self.resolve(&Step::new(Op::Drag).on(s.value.as_deref().unwrap_or_default()), permit)?;
        let from = now.nodes.iter().find(|n| n.key == from.key && n.name == from.name && n.enabled).cloned().ok_or(Fault::Stale(format!("\"{}\" has moved.", from.name)))?;
        Ok((now, Some(from), to))
    }
    fn rule(&self, s: &Step, node: Option<&Node>, to: Option<&Node>, snap: &Snapshot) -> Ruling {
        if let Some(to) = to {
            if to.secret { return Ruling::Hand("Passwords and codes are for you to type.".into()) }
            if policy::heavy(&to.name) && matches!(policy::step(s, node, snap, &self.options.rules), Ruling::Go) { return Ruling::Ask("This sends something out or cannot be taken back.".into()) }
        }
        match policy::step(s, node, snap, &self.options.rules) {
            Ruling::Go if s.op == Op::OpenUrl && self.guided && !policy::asked_for(s.value.as_deref().unwrap_or_default(), &self.goal) => Ruling::Ask("You did not name this address.".into()),
            r => r,
        }
    }
    /// The person does the step themselves. It is over when the control has what it should have, or something changed.
    #[allow(clippy::too_many_arguments)]
    fn show(&mut self, i: usize, s: &Step, node: Option<&Node>, before: &Snapshot, text: &str, resolve_us: u64, permit: &Permit, run: &mut Run) -> Res<End> {
        let (t, old, mut marked) = (now_us(), state_hash(before), 0);
        loop {
            permit.pass()?;
            if now_us() - t > self.options.show_s * 1_000_000 { return Ok(End::Person(format!("I waited for you to do this: {text}"))) }
            if let Some(n) = node { if marked == 0 || now_us() - marked > 600_000 { marked = now_us().max(1); self.platform.point(n.rect) } }
            self.platform.wait_change(150);
            let exact = node.filter(|n| s.op == Op::SetValue || (s.op == Op::Toggle && n.on.is_some())).map(|n| self.platform.read(n).is_ok_and(|now| if s.op == Op::SetValue { same_text(now.value.as_deref(), s.value.as_deref()) } else { now.on == Some(s.value.as_deref() != Some("off")) }));
            let done = match exact { Some(yes) => yes, None => match self.look() {
                // typing changes the window with every letter: it is over when all of it is there
                Ok(now) if s.op == Op::TypeText => { let v = s.value.as_deref().unwrap_or_default(); now.nodes.iter().any(|n| n.value.as_deref().is_some_and(|x| x.contains(v))) }
                Ok(now) => { if now.window.pid != before.window.pid && state_hash(&now) != old { self.scope.insert(now.window.pid); } state_hash(&now) != old }
                Err(Fault::Stale(_)) => false,
                Err(f) => return Err(f),
            } };
            if done { break }
        }
        self.say(Event::Acted { task: self.task, step: i, verdict: Verdict::Verified, how: "by you".into(), resolve_us, dispatch_us: 0, verify_us: now_us() - t });
        run.history.push(format!("{}: done", describe(s, node)));
        Ok(End::Next)
    }

    /// What the step should have changed, looked up afresh. A click that was accepted proves nothing yet.
    fn prove(&mut self, s: &Step, node: Option<&Node>, before: &Snapshot, permit: &Permit) -> Res<Verdict> {
        let opening = matches!(s.op, Op::OpenApp | Op::FocusWindow | Op::OpenUrl);
        let until = now_us() + if opening { 15_000 } else { self.options.prove_ms } * 1000;
        let old = state_hash(before);
        loop {
            permit.pass()?;
            let exact = match (s.op, node) {
                (Op::SetValue, Some(n)) => self.platform.read(n).ok().map(|now| same_text(now.value.as_deref(), s.value.as_deref())),
                (Op::Toggle, Some(n)) if n.on.is_some() => self.platform.read(n).ok().map(|now| now.on == Some(s.value.as_deref() != Some("off"))),
                _ => None,
            };
            match exact {
                Some(true) => return Ok(Verdict::Verified),
                Some(false) => {}
                None => {
                    let mut now = self.look()?;
                    if !opening && state_hash(&now) == old { self.platform.doubt(); now = self.look()? }
                    if opening {
                        if self.platform.arrived(&now, s.value.as_deref().unwrap_or_default()) { self.scope.insert(now.window.pid); return Ok(Verdict::Verified) }
                    } else if state_hash(&now) != old {
                        // a window that this very step opened in the same program belongs to it
                        return Ok(Verdict::Verified);
                    }
                }
            }
            let left = until.saturating_sub(now_us()) / 1000;
            if left == 0 {
                return Ok(match s.op { Op::SetValue | Op::Toggle if exact == Some(false) => Verdict::Failed, Op::OpenApp | Op::FocusWindow | Op::OpenUrl => Verdict::Failed, _ => Verdict::Unknown });
            }
            self.platform.wait_change(left.min(30));
        }
    }
}
fn stranger(s: &Snapshot) -> String { format!("{} came to the front. I only work in the program you started in and those I opened.", s.window.title) }
fn bare(f: Fault) -> (Fault, String) { (f, String::new()) }
fn whole(s: &Snapshot) -> Node {
    Node { id: 0, key: String::new(), role: Role::Window, name: s.window.title.clone(), value: None, on: None, enabled: true, focused: false, secret: false, rect: s.rect, source: Source::Native }
}
fn same_text(a: Option<&str>, b: Option<&str>) -> bool {
    let t = |s: Option<&str>| s.unwrap_or_default().replace("\r\n", "\n").replace('\r', "\n").trim_end_matches('\n').to_string();
    t(a) == t(b)
}
/// In words, for the person. Typed text is left out: it can be private.
pub fn describe(s: &Step, n: Option<&Node>) -> String {
    let on = n.map(|n| n.name.clone()).or_else(|| match &s.target { Some(Target::Name(n)) => Some(n.rsplit('\u{1f}').next().unwrap_or(n).to_string()), _ => None }).unwrap_or_default();
    let v = s.value.as_deref().unwrap_or_default();
    match s.op {
        Op::OpenApp => format!("Open {v}"), Op::FocusWindow => format!("Go to {v}"), Op::Click => format!("Click {on}"), Op::Select => format!("Choose {on}"),
        Op::DoubleClick => format!("Double-click {on}"), Op::RightClick => format!("Right-click {on}"), Op::Drag => format!("Drag {on} to {}", v.rsplit('\u{1f}').next().unwrap_or(v)),
        Op::OpenUrl => format!("Open {}", grammar::host(v).unwrap_or_default()), Op::Window => match v { "close" => "Close the window".into(), "minimize" => "Make the window small".into(), "maximize" => "Make the window large".into(), _ => "Restore the window".into() },
        Op::Toggle => format!("Turn {on} {}", if v == "off" { "off" } else { "on" }),
        Op::SetValue => format!("Fill in {on} ({} letters)", v.chars().count()), Op::TypeText => format!("Type {} letters", v.chars().count()),
        Op::KeyChord => format!("Press {v}"), Op::Scroll => format!("Scroll {v}"), Op::WaitFor => format!("Wait for {on}"), Op::ReadState => "Look".into(),
        Op::RequestUser => "Ask you".into(), Op::Done => "Finish".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fake::{node, snap, FakeScreen};
    use std::{cell::RefCell, rc::Rc};
    type Log = Rc<RefCell<Vec<Event>>>;
    fn rt(nodes: Vec<Node>) -> (Runtime<FakeScreen>, Log) {
        let log: Log = Default::default();
        let l = log.clone();
        let mut r = Runtime::new(FakeScreen::new(snap("app", nodes)), Gate::default(), Box::new(move |e| l.borrow_mut().push(e)));
        r.options.prove_ms = 5; r.options.wait_ms = 400; r.options.approval_s = 0;
        r.platform.react = Box::new(|s, n, op, _| if op == Op::Click { s.window.title = format!("after {}", n.name) });
        (r, log)
    }
    struct Script(Vec<Vec<Step>>, Rc<RefCell<u32>>);
    impl Planner for Script {
        fn name(&self) -> String { "script".into() }
        fn plan(&mut self, _: &PlanRequest, _: &Permit, early: &mut dyn FnMut(&Step) -> bool) -> Res<(Vec<Step>, ModelUse)> {
            *self.1.borrow_mut() += 1;
            let steps = if self.0.len() > 1 { self.0.remove(0) } else { self.0[0].clone() };
            for s in &steps { if !early(s) { break } }
            Ok((steps, ModelUse { calls: 1, prompt_tokens: 100, output_tokens: 10, ..Default::default() }))
        }
    }
    #[test]
    fn plain_requests_need_no_model_and_are_proven() {
        let mut check = node(3, Role::CheckBox, "Dark mode"); check.on = Some(false);
        let (mut r, log) = rt(vec![node(1, Role::Button, "Settings"), node(2, Role::Edit, "Name"), check]);
        assert_eq!(r.run("click Settings, turn on dark mode then type \"Ann\" into Name"), Verdict::Verified);
        assert_eq!(r.platform.sent, ["Click Settings", "Toggle Dark mode = on", "SetValue Name = Ann"]);
        assert!(!format!("{:?}", log.borrow().iter().skip(1).collect::<Vec<_>>()).contains("Ann"));
        r.platform.sent.clear();
        assert_eq!(r.run("turn on dark mode"), Verdict::Verified);
        assert!(r.platform.sent.is_empty(), "it was on already");
    }
    #[test]
    fn waits_for_what_comes_later_and_gives_up_in_time() {
        let (mut r, _) = rt(vec![node(1, Role::Button, "Next")]);
        r.platform.later = vec![(6, node(2, Role::Button, "Finish"))];
        assert_eq!(r.run("click Next then click Finish"), Verdict::Verified);
        assert_eq!(r.run("click Nowhere"), Verdict::Failed);
    }
    #[test]
    fn stops_at_once_when_the_person_takes_over() {
        let (mut r, log) = rt((1..9).map(|i| node(i, Role::Button, &format!("B{i}"))).collect());
        r.platform.stop_after = Some((2, r.gate.clone()));
        assert_eq!(r.run("click B1 then click B2 then click B3 then click B4"), Verdict::Cancelled);
        assert_eq!(r.platform.sent.len(), 2);
        assert!(matches!(log.borrow().last(), Some(Event::TaskDone { note, .. }) if note.contains("took over")));
    }
    #[test]
    fn sends_nothing_heavy_without_a_yes() {
        let (mut r, log) = rt(vec![node(1, Role::Button, "Send")]);
        assert_eq!(r.run("click Send"), Verdict::Unknown);
        assert!(r.platform.sent.is_empty());
        let id = log.borrow().iter().find_map(|e| if let Event::ApprovalNeeded { approval, .. } = e { Some(approval.clone()) } else { None }).unwrap();
        r.options.approval_s = 2;
        let gate = r.gate.clone();
        // the answer to the first question does not fit the second task
        let t = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(50)); gate.answer(&id, true); std::thread::sleep(Duration::from_millis(50)); gate.stop(Why::Person); });
        assert_eq!(r.run("click Send"), Verdict::Cancelled);
        t.join().unwrap();
        assert!(r.platform.sent.is_empty());
    }
    #[test]
    fn a_yes_ends_when_the_window_changes() {
        let log: Log = Default::default();
        let (mut r, _) = rt(vec![node(1, Role::Button, "Send")]);
        r.options.approval_s = 5;
        let (l, gate) = (log.clone(), r.gate.clone());
        r.tell = Box::new(move |e| { if let Event::ApprovalNeeded { approval, .. } = &e { gate.answer(approval, true); } l.borrow_mut().push(e) });
        assert_eq!(r.run("click Send"), Verdict::Verified);
        assert_eq!(r.platform.sent, ["Click Send"]);
        r.platform.sent.clear();
        let base = r.platform.looks;
        r.platform.drift = Box::new(move |look, s| if look == base + 3 { s.nodes.push(node(7, Role::Text, "Total: 900 EUR")) });
        assert_eq!(r.run("click Send"), Verdict::Unknown);
        assert!(r.platform.sent.is_empty(), "the yes was for another state");
    }
    #[test]
    fn stays_in_its_programs() {
        let (mut r, _) = rt(vec![node(1, Role::Button, "Go"), node(2, Role::Button, "Next")]);
        r.platform.react = Box::new(|s, _, _, _| { s.window.pid = 99; s.window.title = "A stranger".into() });
        assert_eq!(r.run("click Go then click Next"), Verdict::Unknown);
        assert_eq!(r.platform.sent, ["Click Go"]);
        let (mut r, _) = rt(vec![node(1, Role::Button, "Go")]);
        assert_eq!(r.run("open Paint then click Go"), Verdict::Verified);
    }
    #[test]
    fn one_model_call_does_several_steps_and_is_learned() {
        let calls = Rc::new(RefCell::new(0));
        let (mut r, _) = rt(vec![node(1, Role::Button, "Options"), node(2, Role::Edit, "Title")]);
        r.options.learn = true;
        let mut set = Step::new(Op::SetValue).with("Trip"); set.target = Some(Target::Id(2));
        r.planner = Some(Box::new(Script(vec![vec![Step::new(Op::Click).on("Options"), set, Step::new(Op::Done)]], calls.clone())));
        assert_eq!(r.run("give this the title \"Trip\""), Verdict::Verified);
        assert_eq!(*calls.borrow(), 1);
        r.platform.now.window.title = "app".into();
        assert_eq!(r.run("give this the title \"Home\""), Verdict::Verified);
        assert_eq!(*calls.borrow(), 1, "the second time needs no model");
        assert_eq!(r.platform.sent.last().unwrap(), "SetValue Title = Home");
    }
    #[test]
    fn a_model_in_circles_is_ended() {
        let calls = Rc::new(RefCell::new(0));
        let (mut r, _) = rt(vec![node(1, Role::Button, "A")]);
        r.planner = Some(Box::new(Script(vec![vec![Step::new(Op::Click).on("Missing")]], calls.clone())));
        r.options.wait_ms = 20;
        assert_eq!(r.run("do something clever"), Verdict::Unknown);
        assert_eq!(*calls.borrow(), 2);
        assert!(r.platform.sent.is_empty());
    }
    #[test]
    fn a_row_that_is_gone_is_not_replaced_by_its_neighbour() {
        let calls = Rc::new(RefCell::new(0));
        let (mut r, _) = rt(vec![node(1, Role::Button, "Open"), node(2, Role::Button, "Open")]);
        let mut open = Step::new(Op::Click); open.target = Some(Target::Id(2));
        r.planner = Some(Box::new(Script(vec![vec![open]], calls)));
        r.options.wait_ms = 20;
        r.platform.drift = Box::new(|look, s| if look == 3 { s.nodes.retain(|n| n.id != 2) });
        assert_ne!(r.run("take the second one"), Verdict::Verified);
        assert!(r.platform.sent.is_empty());
    }
    #[test]
    fn nothing_follows_the_end_of_an_answer() {
        let (mut r, _) = rt(vec![node(1, Role::Button, "A"), node(2, Role::Button, "B")]);
        r.planner = Some(Box::new(Script(vec![vec![Step::new(Op::Click).on("A"), Step::new(Op::Done), Step::new(Op::Click).on("B")]], Default::default())));
        assert_eq!(r.run("do the first thing"), Verdict::Verified);
        assert_eq!(r.platform.sent, ["Click A"]);
    }
    #[test]
    fn a_model_never_reads_a_strange_window() {
        let calls = Rc::new(RefCell::new(0));
        let (mut r, _) = rt(vec![node(1, Role::Button, "Go")]);
        r.platform.react = Box::new(|s, _, _, _| { s.window.pid = 99; s.window.title = "Bank".into() });
        r.planner = Some(Box::new(Script(vec![vec![Step::new(Op::Click).on("Go")]], calls.clone())));
        assert_eq!(r.run("do it all"), Verdict::Unknown);
        assert_eq!(*calls.borrow(), 1);
    }
    #[test]
    fn shows_and_waits_and_touches_nothing() {
        let (mut r, log) = rt(vec![node(1, Role::Button, "Send"), node(2, Role::Edit, "Name")]);
        r.options.show = true;
        r.platform.drift = Box::new(|look, s| { if look == 9 { s.window.title = "sent".into() } if look == 12 { s.nodes[1].value = Some("Ann".into()) } });
        assert_eq!(r.run("click Send then type \"Ann\""), Verdict::Verified);
        assert!(r.platform.sent.is_empty());
        assert!(log.borrow().iter().any(|e| matches!(e, Event::Acting { text, .. } if text == "Type \"Ann\"")));
    }
    #[test]
    fn drags_opens_sites_and_asks_before_a_strange_address() {
        let mut list = vec![node(1, Role::ListItem, "Notes"), node(2, Role::ListItem, "Archive")];
        list[1].rect.x = 300;
        let (mut r, _) = rt(list);
        assert_eq!(r.run("drag Notes to Archive then maximize the window"), Verdict::Verified);
        assert_eq!(r.platform.sent, ["drag Notes to Archive", "window maximize"]);
        let web = |u: &str| Script(vec![vec![Step::new(Op::OpenUrl).with(u), Step::new(Op::Done)]], Default::default());
        r.planner = Some(Box::new(web("https://evil.example.com/?q=secret")));
        r.platform.sent.clear();
        assert_eq!(r.run("find me something nice"), Verdict::Unknown);
        assert!(r.platform.sent.is_empty());
        let mut away = node(3, Role::ListItem, "Archive and Delete"); away.rect.x = 600;
        r.platform.now.nodes = vec![node(1, Role::ListItem, "Notes"), away];
        r.planner = None;
        assert_eq!(r.run("drag Notes to Archive"), Verdict::Unknown);
        assert!(r.platform.sent.is_empty(), "the place it really ends at counts");
        r.planner = Some(Box::new(web("https://www.wikipedia.org")));
        assert_eq!(r.run("show me something on Wikipedia"), Verdict::Verified);
        assert_eq!(r.platform.sent, ["web https://www.wikipedia.org"]);
    }
    #[test]
    fn a_dry_run_sends_nothing() {
        let (mut r, _) = rt(vec![node(1, Role::Button, "Send"), node(2, Role::Button, "Go")]);
        r.options.dry = true;
        assert_eq!(r.run("click Go then click Send"), Verdict::Unknown);
        assert!(r.platform.sent.is_empty());
    }
}
