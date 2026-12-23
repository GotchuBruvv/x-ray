//! The program as others use it. The app around it speaks JSON lines over the pipes of the process: nothing listens on the
//! network, and only who started OpenDive can speak to it.
use opendive_core::{gate::{Gate, Permit, Why}, policy::Rules, recipes::Book, runtime::Runtime, Planner, Platform};
use opendive_models::{Config, Local};
use opendive_protocol::*;
use opendive_windows::{hooks, Desktop};
use serde::Deserialize;
use std::{io::{BufRead, Write}, sync::mpsc};

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Run { goal: String, #[serde(default)] dry: bool, #[serde(default)] show: bool },
    Stop,
    Answer { approval: String, yes: bool },
    /// null: work without a model
    Model { config: Option<Config> },
    Options { #[serde(default)] learn: bool, #[serde(default)] pace_ms: u64, #[serde(default)] rules: Rules },
    Forget,
    /// the person is about to ask something
    Wake,
}
enum Work { Wake, Run(String, bool, bool, Permit), Model(Option<Config>), Options(bool, u64, Rules), Forget }

fn print(e: &Event) { let mut o = std::io::stdout().lock(); let _ = serde_json::to_writer(&mut o, e); let _ = o.write_all(b"\n"); let _ = o.flush(); }
fn flag<'a>(args: &[&'a str], name: &str) -> Option<&'a str> { args.iter().position(|a| *a == name).and_then(|i| args.get(i + 1)).copied() }
pub fn connect(c: &Config) -> opendive_core::Res<Box<dyn Planner>> {
    if let Config::Local { server, model, projector, gpu_layers } = c { let l = Local::start(server, model, projector.as_deref(), *gpu_layers)?; crate::adopt(l.process()); return Ok(Box::new(l)) }
    opendive_models::connect(c)
}
pub fn config(args: &[&str]) -> Option<Config> { let f = flag(args, "--model")?; match std::fs::read(f).map_err(|e| e.to_string()).and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string())) { Ok(c) => Some(c), Err(e) => { eprintln!("{f}: {e}"); std::process::exit(2) } } }

pub fn serve(args: &[&str]) -> i32 {
    let gate = Gate::default();
    let own: Vec<u32> = flag(args, "--own").unwrap_or("").split(',').filter_map(|p| p.parse().ok()).collect();
    let desktop = match Desktop::new(gate.clone(), own) { Ok(d) => d, Err(e) => { print(&Event::Note { text: e.to_string() }); return 1 } };
    let mut rt = Runtime::new(desktop, gate.clone(), Box::new(|e| print(&e)));
    if let Some(d) = flag(args, "--data") { let _ = std::fs::create_dir_all(d); rt.book = Book::open(Some(std::path::Path::new(d).join("recipes.json"))); }
    let (give, take) = mpsc::channel::<Work>();
    let ears = gate.clone();
    // Reading never waits for work: a stop gets through while a model thinks or a window hangs.
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if line.len() > 100_000 { continue }
            let work = match serde_json::from_str::<Command>(&line) {
                Ok(Command::Stop) => { ears.stop(Why::Person); continue }
                Ok(Command::Answer { approval, yes }) => { ears.answer(&approval, yes); continue }
                Ok(Command::Run { goal, dry, show }) => Work::Run(goal.chars().take(4000).collect(), dry, show, ears.begin()),
                Ok(Command::Model { config }) => Work::Model(config),
                Ok(Command::Options { learn, pace_ms, rules }) => Work::Options(learn, pace_ms.min(3000), rules),
                Ok(Command::Forget) => Work::Forget,
                Ok(Command::Wake) => Work::Wake,
                Err(_) => { print(&Event::Note { text: "I did not understand that message.".into() }); continue }
            };
            if give.send(work).is_err() { break }
        }
        ears.stop(Why::Person); // the app around it is gone
    });
    rt.platform.warm();
    print(&Event::Ready { version: env!("CARGO_PKG_VERSION").into(), protocol: PROTOCOL_VERSION, model: None });
    loop {
        // what waits for a question that does not come ends after two minutes
        let work = match take.recv_timeout(std::time::Duration::from_secs(120)) { Ok(w) => w, Err(mpsc::RecvTimeoutError::Timeout) => { if let Some(p) = rt.planner.as_mut() { p.rest() } continue } Err(_) => break };
        match work {
            Work::Wake => if let Some(p) = rt.planner.as_mut() { p.wake() },
            Work::Run(goal, dry, show, permit) => { rt.options.dry = dry; rt.options.show = show; hooks::listen_for(true, !show); rt.run_with(&goal, &permit); hooks::listen(false); }
            Work::Options(learn, pace, rules) => { rt.options.learn = learn; rt.options.pace_ms = pace; rt.options.rules = rules; }
            Work::Forget => rt.book.clear(),
            Work::Model(c) => {
                rt.planner = None; // the old one leaves the memory before the new one comes
                if let Some(c) = c {
                    match connect(&c).and_then(|mut p| opendive_models::check(p.as_mut()).map(|u| (p, u))) { Ok((p, u)) => { print(&Event::Note { text: format!("{} is ready. Its test took {} ms.", p.name(), u.ms) }); rt.planner = Some(p) } Err(e) => print(&Event::Note { text: e.to_string() }) }
                }
                print(&Event::Ready { version: env!("CARGO_PKG_VERSION").into(), protocol: PROTOCOL_VERSION, model: rt.planner.as_ref().map(|p| p.name()) });
            }
        }
    }
    0
}
pub fn once(args: &[&str]) -> i32 {
    let Some(goal) = args.last().filter(|a| !a.starts_with("--")) else { eprintln!("What should I do?"); return 2 };
    let gate = Gate::default();
    let mut d = match Desktop::new(gate.clone(), vec![]) { Ok(d) => d, Err(e) => { eprintln!("{e}"); return 1 } };
    d.warm();
    let asks = gate.clone();
    let mut rt = Runtime::new(d, gate, Box::new(move |e| {
        print(&e);
        if let Event::ApprovalNeeded { approval, action, why, .. } = e { let g = asks.clone(); std::thread::spawn(move || { eprint!("{action}? {why} [y/N] "); let mut s = String::new(); let _ = std::io::stdin().read_line(&mut s); g.answer(&approval, s.trim().eq_ignore_ascii_case("y")); }); }
    }));
    rt.options.dry = args.contains(&"--dry-run");
    if let Some(c) = config(args) { match connect(&c) { Ok(p) => rt.planner = Some(p), Err(e) => { eprintln!("{e}"); return 1 } } }
    hooks::listen(true);
    let v = rt.run(goal);
    hooks::listen(false);
    (v != Verdict::Verified) as i32
}
pub fn look() -> i32 {
    let Ok(mut d) = Desktop::new(Gate::default(), vec![]) else { return 1 };
    match d.observe() {
        Ok(mut s) => { let us = clock::now_us() - s.at_us; if s.nodes.iter().filter(|n| n.role.actionable()).count() < 3 { let more = d.read_pixels(&s); s.nodes.extend(more) } println!("{} ({}) {} controls in {:.1} ms", s.window.title, s.window.app, s.nodes.len(), us as f64 / 1000.0); for n in s.nodes.iter().filter(|n| !n.name.is_empty()).take(80) { println!("{:>4} {:<10} {}", n.id, n.role.word(), n.name.chars().take(70).collect::<String>()) } 0 }
        Err(e) => { eprintln!("{e}"); 1 }
    }
}
pub fn doctor(args: &[&str]) -> i32 {
    let mut d = match Desktop::new(Gate::default(), vec![]) { Ok(d) => d, Err(e) => { println!("UI Automation: {e}"); return 1 } };
    d.warm();
    println!("UI Automation: ok\nInstalled programs: {}\nScreen capture: {}\nText recognition: {}", d.program_count(), if d.camera().is_some_and(|c| c.is_fast()) { "graphics card" } else { "older way" }, if d.reader().is_some() { "ok" } else { "missing: add a language with text recognition in Windows" });
    if let Some(c) = config(args) { let t = std::time::Instant::now(); match connect(&c) { Ok(mut p) => { let load = t.elapsed().as_millis(); println!("Model {}: loaded in {load} ms, test: {}", p.name(), match opendive_models::check(p.as_mut()) { Ok(u) => format!("passed in {} ms", u.ms), Err(e) => e.to_string() }) } Err(e) => println!("Model: {e}") } }
    0
}
