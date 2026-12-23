//! Everything that crosses a boundary in OpenDive: what is on the screen, what may be done, and what happened.
//! All times are microseconds on one monotonic clock that starts with the process.
use serde::{Deserialize, Serialize};

pub const PROTOCOL_VERSION: u32 = 1;

pub mod clock {
    use std::{sync::OnceLock, time::Instant};
    static START: OnceLock<Instant> = OnceLock::new();
    pub fn now_us() -> u64 {
        START.get_or_init(Instant::now).elapsed().as_micros() as u64
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
impl Rect {
    pub fn center(&self) -> (i32, i32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
    pub fn is_empty(&self) -> bool {
        self.w <= 0 || self.h <= 0
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Button, CheckBox, Radio, Edit, ComboBox, List, ListItem, Menu, MenuItem, Tab, Link, Text, Slider, Tree, TreeItem,
    Document, Image, Window, Pane, Other,
}
impl Role {
    pub fn word(self) -> &'static str {
        match self {
            Role::Button => "button", Role::CheckBox => "checkbox", Role::Radio => "radio", Role::Edit => "field",
            Role::ComboBox => "choice", Role::List => "list", Role::ListItem => "item", Role::Menu => "menu",
            Role::MenuItem => "menu item", Role::Tab => "tab", Role::Link => "link", Role::Text => "text",
            Role::Slider => "slider", Role::Tree => "tree", Role::TreeItem => "tree item", Role::Document => "document",
            Role::Image => "image", Role::Window => "window", Role::Pane => "pane", Role::Other => "control",
        }
    }
    pub fn actionable(self) -> bool {
        !matches!(self, Role::Text | Role::Window | Role::Pane | Role::Image | Role::List | Role::Tree | Role::Menu | Role::Other)
    }
}

/// Where a node was seen. Text that was only read from pixels is weaker evidence than a control the app described.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Native,
    Ocr,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Node {
    /// valid in this session only
    pub id: u32,
    /// the app's own identifier, used to find the same control again
    pub key: String,
    pub role: Role,
    pub name: String,
    /// never filled for password fields
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<bool>,
    pub enabled: bool,
    #[serde(default)]
    pub focused: bool,
    #[serde(default)]
    pub secret: bool,
    pub rect: Rect,
    pub source: Source,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct WindowRef {
    pub handle: i64,
    pub pid: u32,
    /// file name of the program, lower case, without .exe
    pub app: String,
    pub title: String,
}

#[derive(Clone, Debug, Default)]
pub struct Snapshot {
    /// changes only when something that matters changed, not with every look
    pub revision: u64,
    pub at_us: u64,
    pub window: WindowRef,
    pub rect: Rect,
    pub nodes: Vec<Node>,
}

/// How a step names what it acts on. An id counts only for the revision it was read in; a name is looked up afresh.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Target {
    Id(u32),
    Name(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Op {
    OpenApp, FocusWindow, /** an https address in the person's own browser */ OpenUrl, /** minimize, maximize, restore or close */ Window,
    Click, DoubleClick, RightClick, /** from the target to the control that the value names */ Drag, SetValue, TypeText, KeyChord, Toggle, Select, Scroll, WaitFor, ReadState, RequestUser, Done,
}

/// One step as the grammar, a recipe or a model proposes it. It carries no authority: the policy decides.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub op: Op,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<Target>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
}
impl Step {
    pub fn new(op: Op) -> Self {
        Step { op, target: None, value: None }
    }
    pub fn on(mut self, name: &str) -> Self {
        self.target = Some(Target::Name(name.into()));
        self
    }
    pub fn with(mut self, value: &str) -> Self {
        self.value = Some(value.into());
        self
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    Verified,
    /// it was done, but nothing on the screen proves it
    Unknown,
    Failed,
    Cancelled,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Route {
    /// written so plainly that no model is needed
    Grammar,
    /// a saved way that worked before
    Recipe,
    Model,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModelUse {
    pub calls: u32,
    pub prompt_tokens: u32,
    /// None: the backend does not tell
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cached_tokens: Option<u32>,
    pub output_tokens: u32,
    pub ms: u32,
}

/// What the graph and the window get. Texts that were typed are never in here, only their length.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "ev", rename_all = "snake_case")]
pub enum Event {
    Ready { version: String, protocol: u32, model: Option<String> },
    TaskStarted { task: u64, goal: String },
    Observed { task: u64, revision: u64, app: String, nodes: usize, us: u64 },
    Routed { task: u64, route: Route, steps: usize },
    ModelAnswered { task: u64, usage: ModelUse },
    ApprovalNeeded { task: u64, approval: String, action: String, why: String, seconds: u64 },
    Acting { task: u64, step: usize, text: String, #[serde(skip_serializing_if = "Option::is_none")] rect: Option<Rect> },
    Acted { task: u64, step: usize, verdict: Verdict, how: String, resolve_us: u64, dispatch_us: u64, verify_us: u64 },
    NeedsPerson { task: u64, why: String },
    TaskDone { task: u64, verdict: Verdict, note: String, ms: u64, usage: ModelUse },
    Note { text: String },
}
