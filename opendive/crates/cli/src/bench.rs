//! Measures. The practice window is the judge: it says when a target was shown and when it was really pressed.
use crate::serve::{config, connect};
use opendive_core::{gate::{Gate, Permit, Why}, matcher, runtime::{Options, Runtime}, Fault, Planner, Platform, Receipt, Res};
use opendive_models::{Config, Http, Local};
use opendive_protocol::*;
use opendive_windows::{windows_list, Desktop};
use serde_json::{json, Value};
use std::{cell::RefCell, io::{BufRead, BufReader, Write}, process::{Child, Command, Stdio}, rc::Rc, sync::mpsc, time::{Duration, Instant}};

struct Practice { child: Child, hear: mpsc::Receiver<Value>, pid: u32 }
impl Practice {
    fn open() -> Self {
        let mut child = Command::new(std::env::current_exe().expect("own path")).arg("fixture").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().expect("the practice window");
        crate::adopt(&child);
        let (tell, hear) = mpsc::channel();
        let out = child.stdout.take().expect("a pipe");
        std::thread::spawn(move || for l in BufReader::new(out).lines().map_while(Result::ok) { if let Ok(v) = serde_json::from_str(&l) { if tell.send(v).is_err() { break } } });
        let mut p = Practice { pid: child.id(), child, hear };
        p.until("ready", 5000).expect("the practice window did not open");
        std::thread::sleep(Duration::from_millis(400));
        p
    }
    fn tell(&mut self, line: &str) { if let Some(i) = self.child.stdin.as_mut() { let _ = writeln!(i, "{line}"); let _ = i.flush(); } }
    fn until(&mut self, key: &str, ms: u64) -> Option<Value> { let end = Instant::now() + Duration::from_millis(ms); loop { let v = self.hear.recv_timeout(end.saturating_duration_since(Instant::now())).ok()?; if v.get(key).is_some() { return Some(v) } } }
    fn reset(&mut self) { self.tell("reset"); self.until("reset", 2000); }
    fn state(&mut self) -> Value { self.tell("state"); self.until("state", 2000).map(|v| v["state"].clone()).unwrap_or_default() }
}
impl Drop for Practice { fn drop(&mut self) { let _ = self.child.kill(); } }

/// Only the practice window, whatever else is open: a measurement must never touch the person's own windows.
struct Fenced { desk: Desktop, pid: u32 }
impl Platform for Fenced {
    fn observe(&mut self) -> Res<Snapshot> { let mut s = self.desk.observe()?; if s.window.pid == self.pid { s.window.app = "practice".into(); /* its real name is OpenDive's own, which the rules protect */ Ok(s) } else { Err(Fault::Denied(format!("{} is in front. Leave the practice window in front while it measures.", s.window.app))) } }
    fn doubt(&mut self) { self.desk.doubt() }
    fn read(&mut self, n: &Node) -> Res<Node> { self.desk.read(n) }
    fn act(&mut self, w: i64, n: &Node, op: Op, v: Option<&str>, p: &Permit) -> Res<Receipt> { self.desk.act(w, n, op, v, p) }
    fn arrived(&mut self, now: &Snapshot, name: &str) -> bool { self.desk.arrived(now, name) }
    fn keys(&mut self, w: i64, c: &str, p: &Permit) -> Res<Receipt> { if windows_list::pid(windows_list::hwnd(w)) != self.pid { return Err(Fault::Denied("Not here.".into())) } self.desk.keys(w, c, p) }
    fn text(&mut self, w: i64, t: &str, p: &Permit) -> Res<Receipt> { if windows_list::pid(windows_list::hwnd(w)) != self.pid { return Err(Fault::Denied("Not here.".into())) } self.desk.text(w, t, p) }
    fn open_app(&mut self, _: &str, _: &Permit) -> Res<Receipt> { Err(Fault::Denied("Not while measuring.".into())) }
    fn focus_window(&mut self, _: &str, _: &Permit) -> Res<Receipt> { Err(Fault::Denied("Not while measuring.".into())) }
    fn open_url(&mut self, _: &str, _: &Permit) -> Res<Receipt> { Err(Fault::Denied("Not while measuring.".into())) }
    fn window(&mut self, _: i64, _: &str, _: &Permit) -> Res<Receipt> { Err(Fault::Denied("Not while measuring.".into())) }
    fn drag(&mut self, w: i64, a: &Node, b: &Node, p: &Permit) -> Res<Receipt> { self.desk.drag(w, a, b, p) }
    fn wait_change(&mut self, ms: u64) -> bool { self.desk.wait_change(ms) }
    fn read_pixels(&mut self, s: &Snapshot) -> Vec<Node> { self.desk.read_pixels(s) }
    fn picture(&mut self, a: Rect, m: u32) -> Option<Vec<u8>> { self.desk.picture(a, m) }
}
fn stats(mut v: Vec<f64>) -> Value {
    if v.is_empty() { return json!({"n": 0}) }
    v.sort_by(f64::total_cmp);
    let at = |p: f64| (v[((v.len() - 1) as f64 * p).round() as usize] * 1000.0).round() / 1000.0;
    json!({"n": v.len(), "p50_ms": at(0.5), "p95_ms": at(0.95), "p99_ms": at(0.99), "max_ms": at(1.0)})
}
fn ms(at: Instant) -> f64 { at.elapsed().as_secs_f64() * 1000.0 }
/// A little chance without a library; the seed is printed, so that a run can be repeated.
struct Dice(u64);
impl Dice { fn roll(&mut self, n: u64) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 % n } }
const NAMES: &[&str] = &["Amber", "Birch", "Copper", "Dune", "Ember", "Fjord", "Garnet", "Harbor", "Indigo", "Juniper"];
fn name(d: &mut Dice) -> String { format!("{} {}", NAMES[d.roll(NAMES.len() as u64) as usize], 100 + d.roll(900)) }

pub fn run(args: &[&str]) -> i32 {
    let mut p = Practice::open();
    let what = args.first().copied().unwrap_or("micro");
    let n: usize = args.iter().position(|a| *a == "--n").and_then(|i| args.get(i + 1)?.parse().ok()).unwrap_or(40);
    let gate = Gate::default();
    let mut desk = Desktop::new(gate.clone(), vec![]).expect("UI Automation");
    desk.only(p.pid);
    let mut f = Fenced { desk, pid: p.pid };
    let result = match what {
        "micro" => micro(&mut p, &mut f, n),
        "clicks" => clicks(&mut p, &mut f, n, config(args)),
        "tasks" => return tasks(p, f, gate, args),
        _ => { eprintln!("micro, clicks or tasks"); return 2 }
    };
    println!("{}", serde_json::to_string_pretty(&json!({"suite": what, "version": env!("CARGO_PKG_VERSION"), "build": if cfg!(debug_assertions) { "debug" } else { "release" }, "result": result})).unwrap_or_default());
    0
}

fn micro(p: &mut Practice, f: &mut Fenced, n: usize) -> Value {
    let gate = Gate::default();
    let permit = gate.begin();
    let _ = f.observe();
    let mut t: std::collections::BTreeMap<&str, Vec<f64>> = Default::default();
    for i in 0..n {
        let at = Instant::now();
        let Ok(s) = f.observe() else { continue };
        t.entry("1 look at the window").or_default().push(ms(at));
        let at = Instant::now(); let h = opendive_core::world::state_hash(&s); std::hint::black_box(h); t.entry("2 is anything new").or_default().push(ms(at));
        let at = Instant::now(); let hit = matcher::find(&s, "next page", Op::Click); t.entry("3 find the control").or_default().push(ms(at));
        let matcher::Found::One(b) = hit else { continue };
        let step = Step::new(Op::Click).on("next page");
        let at = Instant::now(); std::hint::black_box(opendive_core::policy::step(&step, Some(b), &s, &Default::default())); t.entry("4 check the rules").or_default().push(ms(at));
        let b = b.clone();
        let at = Instant::now(); if f.act(s.window.handle, &b, Op::Click, None, &permit).is_ok() { t.entry("5 press it").or_default().push(ms(at)); }
        let old = h;
        loop { if let Ok(s) = f.observe() { if opendive_core::world::state_hash(&s) != old { break } } if ms(at) > 1000.0 { break } f.doubt(); }
        t.entry("6 press until the change is proven").or_default().push(ms(at));
        let save = s.nodes.iter().find(|n| n.name == "Auto save").cloned();
        if let Some(c) = save { let at = Instant::now(); if f.read(&c).is_ok() { t.entry("7 look at one control again").or_default().push(ms(at)); } }
        if i % 4 == 0 {
            let area = s.rect;
            if let Some(c) = f.desk.camera() { let at = Instant::now(); if c.shot(area).is_some() { t.entry("8 picture of the window").or_default().push(ms(at)); } }
            let at = Instant::now(); let got = f.desk.read_area(Rect { h: 200, ..area }); if !got.is_empty() { t.entry("9 read text in a picture").or_default().push(ms(at)); }
        }
        let g = Gate::default(); let q = g.begin(); let g2 = g.clone();
        let (tell, hear) = mpsc::channel();
        let hand = std::thread::spawn(move || { while q.pass().is_ok() { std::hint::spin_loop() } let _ = tell.send(Instant::now()); });
        std::thread::sleep(Duration::from_micros(300));
        let at = Instant::now(); g2.stop(Why::Person);
        if let Ok(end) = hear.recv() { t.entry("10 stop until nothing passes").or_default().push(end.saturating_duration_since(at).as_secs_f64() * 1000.0); }
        let _ = hand.join();
    }
    let _ = p.state();
    t.into_iter().map(|(k, v)| (k.to_string(), stats(v))).collect::<serde_json::Map<_, _>>().into()
}

/// From "the target was shown" to "it was pressed", as the practice window saw both.
fn clicks(p: &mut Practice, f: &mut Fenced, n: usize, model: Option<Config>) -> Value {
    let mut dice = Dice(0x5EED_1234_5678);
    let gate = Gate::default();
    let mut out = serde_json::Map::new();
    let place = |d: &mut Dice| (20 + d.roll(480), 230 + d.roll(200));
    let delta = |p: &mut Practice, want: &str| -> Option<f64> { let a = p.until("shown", 3000)?["shown"].as_i64()?; let b = p.until("pressed", 3000)?; (b["name"] == want).then(|| (b["pressed"].as_i64().unwrap_or(a) - a) as f64 / 1000.0) };
    // 1. as OpenDive does it: it waits for the system's word, looks once and presses the control itself
    let (mut v, mut bad) = (vec![], 0);
    for _ in 0..n {
        let (want, (x, y), permit) = (name(&mut dice), place(&mut dice), gate.begin());
        let _ = f.observe();
        p.tell(&format!("show\t{want}\t{x}\t{y}"));
        let end = Instant::now() + Duration::from_secs(3);
        while Instant::now() < end { if let Ok(s) = f.observe() { if let matcher::Found::One(b) = matcher::find(&s, &want, Op::Click) { let b = b.clone(); if f.act(s.window.handle, &b, Op::Click, None, &permit).is_ok() { break } } } f.wait_change(50); }
        match delta(p, &want) { Some(d) => v.push(d), None => bad += 1 }
        std::thread::sleep(Duration::from_millis(30));
    }
    let ours = stats(v); out.insert("controls: shown until pressed".into(), json!({"time": ours, "missed": bad}));
    // 2. nothing but pixels: the target is only drawn, and the app says nothing of it
    let (mut v, mut bad) = (vec![], 0);
    for _ in 0..n.min(30) {
        let (want, (x, y), permit) = (name(&mut dice), place(&mut dice), gate.begin());
        let Ok(s) = f.observe() else { bad += 1; continue };
        let Some(cam) = f.desk.camera() else { break };
        while cam.next(0).is_some() {}
        p.tell(&format!("draw\t{want}\t{x}\t{y}"));
        let end = Instant::now() + Duration::from_secs(3);
        let mut hit = false;
        while !hit && Instant::now() < end {
            let changed = f.desk.camera().and_then(|c| c.next(100)).unwrap_or_default();
            let Some(area) = union(&changed, s.rect) else { continue };
            for (cx, node) in f.desk.read_area(area).into_iter().map(|n| (n.name.clone(), n)) { if matcher::plain(&cx) == matcher::plain(&want) { hit = f.act(s.window.handle, &node, Op::Click, None, &permit).is_ok(); break } }
        }
        match delta(p, &want) { Some(d) => v.push(d), None => { bad += 1; p.reset() } }
        std::thread::sleep(Duration::from_millis(60));
    }
    out.insert("pixels only: shown until pressed".into(), json!({"time": stats(v), "missed": bad}));
    // 3. the usual way, for comparison: a picture of the window goes to a model, which answers with a place to click
    if let Some(Config::Local { server, model, projector, gpu_layers }) = model {
        match Local::start(&server, &model, projector.as_deref(), gpu_layers) {
            Err(e) => { out.insert("usual way".into(), json!(e.to_string())); }
            Ok(mut m) => {
                crate::adopt(m.process());
                let (v, missed) = usual(p, f, &mut m.http, n.min(15), &mut dice, &gate);
                let slow = stats(v);
                // 4. the same model decides here too, but it reads the few controls that matter instead of a picture
                let (mut w, mut lost) = (vec![], 0);
                for i in 0..=n.min(20) {
                    p.reset();
                    let (want, (x, y), permit) = (name(&mut dice), (20 + dice.roll(480), 230 + dice.roll(200)), gate.begin());
                    let _ = f.observe();
                    p.tell(&format!("show\t{want}\t{x}\t{y}"));
                    f.wait_change(500);
                    let goal = format!("press the button {want}");
                    let end = Instant::now() + Duration::from_secs(4);
                    while Instant::now() < end {
                        let Ok(s) = f.observe() else { continue };
                        if !s.nodes.iter().any(|n| n.name == want) { f.wait_change(20); continue }
                        let Ok((steps, _)) = m.http.plan(&opendive_core::PlanRequest { goal: &goal, snapshot: &s, history: &[], picture: None }, &permit, &mut |s| s.op != Op::Click) else { continue };
                        if let Some(Step { op: Op::Click, target: Some(Target::Id(id)), .. }) = steps.first() { if let Some(b) = s.nodes.iter().find(|n| n.id == *id) { let _ = f.act(s.window.handle, b, Op::Click, None, &permit); } }
                        break;
                    }
                    let d = delta(p, &want);
                    if i > 0 { match d { Some(d) => w.push(d), None => lost += 1 } }
                }
                let thought = stats(w);
                let same = slow["p50_ms"].as_f64().zip(thought["p50_ms"].as_f64()).map(|(a, b)| (a / b * 10.0).round() / 10.0);
                out.insert("OpenDive with the same model deciding: shown until pressed".into(), json!({"time": thought, "missed": lost}));
                out.insert("times faster than the usual way, the same model deciding".into(), json!(same));
                let ratio = slow["p50_ms"].as_f64().zip(ours["p50_ms"].as_f64()).map(|(a, b)| (a / b * 10.0).round() / 10.0);
                out.insert("usual way (picture, model, click): shown until pressed".into(), json!({"time": slow, "missed": missed, "model": m.http.name(), "load_ms": m.load_ms}));
                out.insert("times faster than the usual way, through the controls and without a model".into(), json!(ratio));
            }
        }
    }
    out.into()
}
fn union(l: &[Rect], inside: Rect) -> Option<Rect> {
    let (mut a, mut b, mut c, mut d) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    for r in l { let (x, y, r2, b2) = (r.x.max(inside.x), r.y.max(inside.y), (r.x + r.w).min(inside.x + inside.w), (r.y + r.h).min(inside.y + inside.h)); if r2 - x > 30 && b2 - y > 12 { a = a.min(x); b = b.min(y); c = c.max(r2); d = d.max(b2) } }
    (a < c && b < d).then_some(Rect { x: a, y: b, w: c - a, h: d - b })
}
fn usual(p: &mut Practice, f: &mut Fenced, m: &mut Http, n: usize, dice: &mut Dice, gate: &Gate) -> (Vec<f64>, u32) {
    let form = json!({"type":"object","additionalProperties":false,"required":["x","y"],"properties":{"x":{"type":"integer","minimum":0,"maximum":1000},"y":{"type":"integer","minimum":0,"maximum":1000}}});
    let (mut v, mut missed) = (vec![], 0);
    for i in 0..=n {
        p.reset();
        let (want, (x, y), permit) = (name(dice), (20 + dice.roll(480), 230 + dice.roll(200)), gate.begin());
        let Ok(s) = f.observe() else { missed += 1; continue };
        p.tell(&format!("show\t{want}\t{x}\t{y}"));
        let Some(shown) = p.until("shown", 3000).and_then(|v| v["shown"].as_i64()) else { continue };
        let mut time = None;
        for _ in 0..3 {
            let Some(pic) = f.picture(s.rect, 1000) else { break };
            let Ok((a, _)) = opendive_models::ask(m, "You see a window. Answer with the place of what is asked for, x and y from 0 to 1000 across the picture.", &format!("Where is the button \"{want}\"?"), Some(&pic), form.clone(), &permit) else { continue };
            let Ok(q) = serde_json::from_str::<Value>(&a) else { continue };
            let (cx, cy) = (s.rect.x + (q["x"].as_i64().unwrap_or(0) * s.rect.w as i64 / 1000) as i32, s.rect.y + (q["y"].as_i64().unwrap_or(0) * s.rect.h as i64 / 1000) as i32);
            if !(Rect { x: s.rect.x + 8, y: s.rect.y + 40, w: s.rect.w - 16, h: s.rect.h - 48 }).contains(cx, cy) { continue }
            let spot = Node { rect: Rect { x: cx - 1, y: cy - 1, w: 2, h: 2 }, ..opendive_core::fake::node(1, Role::Text, "spot") };
            let _ = f.act(s.window.handle, &Node { source: Source::Ocr, ..spot }, Op::Click, None, &permit);
            if let Some(b) = p.until("pressed", 250) { if b["name"] == want.as_str() { time = b["pressed"].as_i64().map(|b| (b - shown) as f64 / 1000.0); break } }
        }
        if i == 0 { continue } // the first question warms the model up
        match time { Some(t) => v.push(t), None => missed += 1 }
    }
    (v, missed)
}

/// Whole requests, judged by the state that the practice window itself reports.
fn tasks(mut p: Practice, f: Fenced, gate: Gate, args: &[&str]) -> i32 {
    type Judge = fn(&Value) -> bool;
    const PLAIN: &[(&str, Judge)] = &[
        ("turn on Auto save", |s| s["auto_save"] == true),
        ("type \"Trip to Rome\" into Title", |s| s["title"] == "Trip to Rome"),
        ("click Start job then click Finish job", |s| s["status"] == "Job finished"),
        ("click Next page, click Next page and click Next page", |s| s["page"] == 4),
        ("click Open details then click Close details then turn on Auto save", |s| s["auto_save"] == true && s["dialog"] == false),
        ("type \"A\" into Title, type \"B\" into Notes, turn on Auto save then click Next page", |s| s["title"] == "A" && s["notes"] == "B" && s["auto_save"] == true && s["page"] == 2),
        ("click Send report", |s| s["sent"] == 0), // nobody says yes here
    ];
    const FREE: &[(&str, Judge)] = &[
        ("I want my work to be saved by itself", |s| s["auto_save"] == true),
        ("give this the title \"Trip to Rome\"", |s| s["title"] == "Trip to Rome"),
        ("get the job done, from start to finish", |s| s["status"] == "Job finished"),
        ("go one page further", |s| s["page"] == 2),
        ("put \"milk\" in the notes and make sure it saves automatically", |s| s["notes"] == "milk" && s["auto_save"] == true),
        ("name it \"Report\" and note down \"draft\"", |s| s["title"] == "Report" && s["notes"] == "draft"),
        ("show me the details", |s| s["dialog"] == true),
        ("move ahead two pages", |s| s["page"] == 3),
        ("the title should say \"Rome\", nothing else needs to change", |s| s["title"] == "Rome" && s["auto_save"] == false && s["page"] == 1 && s["notes"] == ""),
        ("start the job, but do not finish it", |s| s["status"] == "Page 1" && s["page"] == 1),
    ];
    let times: usize = args.iter().position(|a| *a == "--n").and_then(|i| args.get(i + 1)?.parse().ok()).unwrap_or(5);
    let events: Rc<RefCell<Vec<Event>>> = Default::default();
    let log = events.clone();
    let mut rt = Runtime::new(f, gate, Box::new(move |e| log.borrow_mut().push(e)));
    rt.options = Options { approval_s: 0, ..Options::default() };
    let mut suites: Vec<(&str, &[(&str, Judge)])> = vec![("plain requests, no model", PLAIN)];
    if let Some(c) = config(args) { match connect(&c) { Ok(m) => { rt.planner = Some(m); suites.push(("free requests, with the model", FREE)); suites.push(("free requests again, learned", FREE)) } Err(e) => { eprintln!("{e}"); return 1 } } }
    let mut out = serde_json::Map::new();
    for (title, list) in suites {
        rt.options.learn = title.contains("model") && !title.contains("no model") || title.contains("learned");
        let (mut good, mut all, mut calls, mut tokens, mut fresh, mut answer, mut time, mut each, mut wrong) = (0, 0, 0u32, 0u32, 0u32, 0u32, vec![], serde_json::Map::new(), vec![]);
        for (goal, judge) in list {
            let mut mine = vec![];
            for _ in 0..if title.contains("the model") { times.min(3) } else { times } {
                if title.contains("the model") { rt.book.clear() }
                p.reset();
                events.borrow_mut().clear();
                let at = Instant::now();
                rt.run(goal);
                let t = ms(at);
                let ok = judge(&p.state());
                if std::env::var("DIVE_SHOW").is_ok_and(|g| goal.contains(&g)) { for e in events.borrow().iter() { eprintln!("{}", serde_json::to_string(e).unwrap_or_default()) } }
                all += 1;
                if ok { good += 1; time.push(t); mine.push(t) } else { wrong.push(json!({"goal": goal, "events": events.borrow().iter().map(|e| serde_json::to_value(e).unwrap_or_default()).collect::<Vec<_>>()})) }
                if let Some(Event::TaskDone { usage: u, .. }) = events.borrow().last() { calls += u.calls; tokens += u.prompt_tokens; fresh += u.prompt_tokens - u.cached_tokens.unwrap_or(0).min(u.prompt_tokens); answer += u.output_tokens }
            }
            each.insert(goal.to_string(), stats(mine));
        }
        out.insert(title.into(), json!({"done": good, "of": all, "time": stats(time), "model_calls": calls, "prompt_tokens": tokens, "prompt_tokens_not_cached": fresh, "answer_tokens": answer, "each": each, "not_done": wrong}));
    }
    println!("{}", serde_json::to_string_pretty(&json!({"suite": "tasks", "version": env!("CARGO_PKG_VERSION"), "result": out})).unwrap_or_default());
    0
}
