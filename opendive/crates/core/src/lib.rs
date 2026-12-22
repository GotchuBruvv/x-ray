//! The part of OpenDive that knows nothing of Windows or of models: it can run with a made-up screen, and its tests do.
pub mod fake;
pub mod gate;
pub mod grammar;
pub mod matcher;
pub mod policy;
pub mod prompt;
pub mod recipes;
pub mod runtime;
pub mod world;

use gate::Permit;
use opendive_protocol::{ModelUse, Node, Op, Rect, Snapshot, Step};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fault {
    /// stopped by the person; nothing was sent after that
    Cancelled,
    /// the control is gone or changed: look again
    Stale(String),
    /// the app does not offer this
    Unsupported(String),
    /// Windows refused, for example for a program that runs as administrator
    Denied(String),
    Failed(String),
}
impl std::fmt::Display for Fault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Fault::Cancelled => write!(f, "Stopped."),
            Fault::Stale(s) | Fault::Unsupported(s) | Fault::Denied(s) | Fault::Failed(s) => write!(f, "{s}"),
        }
    }
}
pub type Res<T> = Result<T, Fault>;

/// How a step was carried out, for the graph.
#[derive(Clone, Debug, Default)]
pub struct Receipt {
    pub how: &'static str,
    /// from the last check of the stop gate until the system had taken the action
    pub dispatch_us: u64,
}

/// The eyes and hands. Implementations ask the permit immediately before each thing they send.
pub trait Platform {
    /// The window that the person works in: the front one that does not belong to OpenDive or the app around it.
    fn observe(&mut self) -> Res<Snapshot>;
    /// The next look must take in everything: some programs change without a word to the system.
    fn doubt(&mut self) {}
    /// One control again, much cheaper than the whole window.
    fn read(&mut self, node: &Node) -> Res<Node>;
    fn act(&mut self, node: &Node, op: Op, value: Option<&str>, permit: &Permit) -> Res<Receipt>;
    /// Keys go only to this window: it is checked again right before.
    fn keys(&mut self, window: i64, chord: &str, permit: &Permit) -> Res<Receipt>;
    fn text(&mut self, window: i64, text: &str, permit: &Permit) -> Res<Receipt>;
    fn open_app(&mut self, name: &str, permit: &Permit) -> Res<Receipt>;
    fn focus_window(&mut self, name: &str, permit: &Permit) -> Res<Receipt>;
    /// Sleeps until the system reports a change on the screen, or the time is over.
    fn wait_change(&mut self, ms: u64) -> bool;
    /// Text that is only drawn, read from the pixels. An empty list when it cannot.
    fn read_pixels(&mut self, _snap: &Snapshot) -> Vec<Node> {
        Vec::new()
    }
    fn picture(&mut self, _area: Rect, _max_side: u32) -> Option<Vec<u8>> {
        None
    }
}

pub struct PlanRequest<'a> {
    pub goal: &'a str,
    pub snapshot: &'a Snapshot,
    /// what was done so far, newest last
    pub history: &'a [String],
    pub picture: Option<Vec<u8>>,
}
pub trait Planner {
    fn name(&self) -> String;
    fn sees(&self) -> bool {
        false
    }
    /// `early` gets each step as soon as it is whole, while the rest is still being thought of. It says false when the rest
    /// is not wanted any more. A planner that cannot do that never calls it.
    fn plan(&mut self, req: &PlanRequest, permit: &Permit, early: &mut dyn FnMut(&Step) -> bool) -> Res<(Vec<Step>, ModelUse)>;
}
