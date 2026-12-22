//! Models are parts that can be exchanged. Each connection turns the same small prompt into the same checked steps.
//!
//! - `local`: a model file on this computer, run by llama.cpp that OpenDive starts and ends itself
//! - `http`: any server that speaks the common chat format: Ollama, LM Studio, vLLM, llama.cpp, or one on the internet
//! - `command`: any program that reads a question and prints an answer: the subscriptions of Claude Code, Codex,
//!   Antigravity (Gemini) and OpenCode
//!
//! To add another kind, write a type with `Planner` and one line in `connect`.
mod command;
mod http;
mod local;
use opendive_core::{Fault, Planner, Res};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Config {
    Local { server: String, model: String, #[serde(default)] projector: Option<String>, #[serde(default)] gpu_layers: Option<u32> },
    Http { url: String, model: String, #[serde(default)] key: Option<String>, #[serde(default)] sees: bool, /** the screen's texts may leave this computer */ #[serde(default)] remote: bool },
    Command { #[serde(default)] name: Option<String>, program: String, #[serde(default)] args: Vec<String>, #[serde(default)] env: std::collections::BTreeMap<String, String>, #[serde(default)] talk: Talk },
}
pub fn connect(c: &Config) -> Res<Box<dyn Planner>> {
    Ok(match c {
        Config::Local { server, model, projector, gpu_layers } => Box::new(local::Local::start(server, model, projector.as_deref(), *gpu_layers)?),
        Config::Http { url, model, key, sees, remote } => Box::new(http::Http::new(url, model, key.clone(), *sees, *remote)?),
        Config::Command { name, program, args, env, talk } => Box::new(command::Command::new(name.as_deref(), program, args, env, *talk)),
    })
}
/// One tiny question with a known answer. It tells whether a model keeps to the form and can find a control.
pub fn check(p: &mut dyn Planner) -> Res<opendive_protocol::ModelUse> {
    use opendive_protocol::*;
    let button = |id: u32, name: &str| Node { id, key: id.to_string(), role: Role::Button, name: name.into(), value: None, on: None, enabled: true, focused: false, secret: false, rect: Rect { x: 0, y: id as i32 * 40, w: 90, h: 30 }, source: Source::Native };
    let snapshot = Snapshot { window: WindowRef { handle: 1, pid: 1, app: "test".into(), title: "Test".into() }, nodes: vec![button(4, "Cancel"), button(7, "Continue"), button(9, "Help")], ..Default::default() };
    let (steps, usage) = p.plan(&opendive_core::PlanRequest { goal: "go on to the next page", snapshot: &snapshot, history: &[], picture: None }, &opendive_core::gate::Gate::default().begin(), &mut |_| true)?;
    match steps.first() { Some(Step { op: Op::Click, target: Some(Target::Id(7)), .. }) => Ok(usage), _ => Err(Fault::Unsupported("The model answered, but did not find the right button in a simple test. A larger one may do better.".into())) }
}
pub use command::{Talk, ADOPT};
pub use http::{ask, Http};
pub use local::Local;
