//! UI Automation. The whole window comes over in one call with everything that is needed: asking control by control is what
//! makes others slow.
use crate::{apps, capture::Camera, hooks, input, ocr::Reader, windows_list::*};
use opendive_core::{gate::{Gate, Permit}, Fault, Platform, Receipt, Res};
use opendive_protocol::{clock::now_us, *};
use std::{collections::HashMap, sync::{atomic::{AtomicU8, Ordering::SeqCst}, mpsc, Arc}, time::Duration};
use windows::core::{Interface, BSTR};
use windows::Win32::{Foundation::*, System::{Com::*, Variant::VARIANT}, UI::{Accessibility::*, WindowsAndMessaging::*}};

type Element = IUIAutomationElement;
struct Sent<T>(T);
unsafe impl<T> Send for Sent<T> {}
type Job = Box<dyn FnOnce() -> windows::core::Result<()> + Send>;
struct Order { job: Job, permit: Permit, /** 0 waits, 1 begun, 2 called off */ state: Arc<AtomicU8>, back: mpsc::Sender<Res<()>> }

/// Some programs answer a click only when the window it opened is closed again. So clicks run on a thread of their own.
struct Hand { orders: mpsc::Sender<Order> }
impl Hand {
    fn new() -> Self {
        let (orders, work) = mpsc::channel::<Order>();
        std::thread::spawn(move || {
            unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
            for o in work {
                // The stop is asked here, right before the click: this thread may have come late.
                let r = o.permit.pass().and_then(|()| match o.state.compare_exchange(0, 1, SeqCst, SeqCst) { Ok(_) => (o.job)().map_err(fault), Err(_) => Err(Fault::Cancelled) });
                let _ = o.back.send(r);
            }
        });
        Hand { orders }
    }
    fn run(&mut self, job: Job, permit: &Permit) -> Res<()> {
        let (back, hear) = mpsc::channel();
        let state = Arc::new(AtomicU8::new(0));
        if self.orders.send(Order { job, permit: permit.clone(), state: state.clone(), back }).is_err() { *self = Hand::new(); return Err(Fault::Failed("Try again.".into())); }
        match hear.recv_timeout(Duration::from_millis(400)) {
            Ok(r) => r,
            Err(_) => {
                *self = Hand::new(); // the next click must not queue behind this one
                // Not begun yet: then it never will be. Begun: whether it worked is looked up afterwards.
                if state.compare_exchange(0, 2, SeqCst, SeqCst).is_ok() { Err(Fault::Failed("The control did not answer in time.".into())) } else { Ok(()) }
            }
        }
    }
}
fn fault(e: windows::core::Error) -> Fault {
    match e.code().0 as u32 {
        0x80040201 | 0x80040200 => Fault::Stale("The control is gone or switched off.".into()),
        0x80070005 => Fault::Denied("Windows does not allow this for that program. It may run as administrator.".into()),
        0x80040204 | 0x80131509 => Fault::Unsupported("The control does not offer this.".into()),
        _ => Fault::Failed(format!("Windows says: {}", e.message().trim())),
    }
}
pub struct Desktop {
    ui: IUIAutomation,
    want: IUIAutomationCacheRequest,
    shown: IUIAutomationCondition,
    own: Vec<u32>,
    elements: HashMap<String, Element>,
    prefer: Option<HWND>,
    /// for measurements: this program and no other
    only: Option<u32>,
    opening: Option<Opening>,
    /// the window that was opened or brought forward last
    there: Option<i64>,
    /// a website that was just opened: the titles of the windows before, and when
    page: Option<(Vec<(i64, String)>, u64)>,
    apps: Vec<apps::App>,
    hand: Hand,
    seen: u64,
    last: Option<Last>,
    camera: Option<Camera>,
    reader: Option<Reader>,
}
/// The last look, and which window of the system each control is, where it is one of its own.
struct Opening { name: String, id: String, before: Vec<i64>, /** a website: a window of the browser that is open already will do */ web: bool }
struct Last { snap: Snapshot, owner: Vec<i64>, full_us: u64 }
/// After this long everything is looked at again, in case a program did not tell about a change.
const TRUST_US: u64 = 250_000;
const PROPS: &[UIA_PROPERTY_ID] = &[UIA_NativeWindowHandlePropertyId, UIA_NamePropertyId, UIA_ControlTypePropertyId, UIA_AutomationIdPropertyId, UIA_BoundingRectanglePropertyId, UIA_IsEnabledPropertyId, UIA_HasKeyboardFocusPropertyId,
    UIA_IsPasswordPropertyId, UIA_ValueValuePropertyId, UIA_ToggleToggleStatePropertyId, UIA_SelectionItemIsSelectedPropertyId, UIA_IsTogglePatternAvailablePropertyId, UIA_IsSelectionItemPatternAvailablePropertyId, UIA_IsValuePatternAvailablePropertyId];

fn role(t: UIA_CONTROLTYPE_ID) -> Role {
    match t {
        UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId => Role::Button, UIA_CheckBoxControlTypeId => Role::CheckBox, UIA_RadioButtonControlTypeId => Role::Radio,
        UIA_EditControlTypeId | UIA_SpinnerControlTypeId => Role::Edit, UIA_ComboBoxControlTypeId => Role::ComboBox, UIA_ListControlTypeId | UIA_DataGridControlTypeId | UIA_TableControlTypeId => Role::List,
        UIA_ListItemControlTypeId | UIA_DataItemControlTypeId => Role::ListItem, UIA_MenuControlTypeId | UIA_MenuBarControlTypeId => Role::Menu, UIA_MenuItemControlTypeId => Role::MenuItem,
        UIA_TabItemControlTypeId => Role::Tab, UIA_HyperlinkControlTypeId => Role::Link, UIA_TextControlTypeId => Role::Text, UIA_SliderControlTypeId => Role::Slider,
        UIA_TreeControlTypeId => Role::Tree, UIA_TreeItemControlTypeId => Role::TreeItem, UIA_DocumentControlTypeId => Role::Document, UIA_ImageControlTypeId => Role::Image,
        UIA_WindowControlTypeId => Role::Window, UIA_PaneControlTypeId | UIA_GroupControlTypeId | UIA_TabControlTypeId | UIA_ToolBarControlTypeId => Role::Pane, _ => Role::Other,
    }
}
unsafe fn words(v: &VARIANT) -> Option<String> { unsafe { let i = &v.Anonymous.Anonymous; (i.vt == windows::Win32::System::Variant::VT_BSTR).then(|| i.Anonymous.bstrVal.to_string()) } }
unsafe fn flag(e: &Element, p: UIA_PROPERTY_ID) -> bool { unsafe { e.GetCachedPropertyValue(p).ok().and_then(|v| bool::try_from(&v).ok()).unwrap_or(false) } }
unsafe fn number(e: &Element, p: UIA_PROPERTY_ID) -> Option<i32> { unsafe { e.GetCachedPropertyValue(p).ok().and_then(|v| i32::try_from(&v).ok()) } }
unsafe fn base(e: &Element) -> String { unsafe { format!("{}:{}", e.CachedAutomationId().map(|a| a.to_string()).unwrap_or_default(), e.CachedControlType().map(|t| t.0).unwrap_or(0)) } }
unsafe fn node(e: &Element, key: String, id: u32) -> Option<Node> {
    unsafe {
        let mut role = role(e.CachedControlType().ok()?);
        let r = e.CachedBoundingRectangle().ok()?;
        let secret = e.CachedIsPassword().map(|b| b.as_bool()).unwrap_or(false);
        let on = if flag(e, UIA_IsTogglePatternAvailablePropertyId) { number(e, UIA_ToggleToggleStatePropertyId).map(|s| s == 1) }
            else if flag(e, UIA_IsSelectionItemPatternAvailablePropertyId) { Some(flag(e, UIA_SelectionItemIsSelectedPropertyId)) } else { None };
        // a switch in Windows 11 says that it is a button
        if role == Role::Button && flag(e, UIA_IsTogglePatternAvailablePropertyId) { role = Role::CheckBox; }
        let value = (!secret && flag(e, UIA_IsValuePatternAvailablePropertyId)).then(|| e.GetCachedPropertyValue(UIA_ValueValuePropertyId).ok().and_then(|v| words(&v))).flatten().map(|mut v| { if v.len() > 4000 { v.truncate(v.floor_char_boundary(4000)); } v });
        Some(Node { id, key, role, name: e.CachedName().map(|n| n.to_string()).unwrap_or_default(), value, on, enabled: e.CachedIsEnabled().map(|b| b.as_bool()).unwrap_or(true),
            focused: e.CachedHasKeyboardFocus().map(|b| b.as_bool()).unwrap_or(false), secret, rect: Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }, source: Source::Native })
    }
}
impl Desktop {
    /// `own`: programs whose windows are never looked at or touched, such as the app around OpenDive.
    pub fn new(gate: Gate, mut own: Vec<u32>) -> Res<Self> {
        own.push(std::process::id());
        unsafe {
            let _ = windows::Win32::UI::HiDpi::SetProcessDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let ui: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).map_err(fault)?;
            if let Ok(two) = ui.cast::<IUIAutomation2>() { let _ = two.SetConnectionTimeout(1500); let _ = two.SetTransactionTimeout(3000); let _ = two.SetAutoSetFocus(false); }
            let want = ui.CreateCacheRequest().map_err(fault)?;
            for p in PROPS { want.AddProperty(*p).map_err(fault)?; }
            let seen = ui.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false)).map_err(fault)?;
            let shown = ui.CreateAndCondition(&ui.ControlViewCondition().map_err(fault)?, &seen).map_err(fault)?;
            hooks::start(gate, own.clone());
            Ok(Desktop { ui, want, shown, own, elements: HashMap::new(), prefer: None, only: None, opening: None, there: None, page: None, apps: vec![], hand: Hand::new(), seen: 0, last: None, camera: None, reader: None })
        }
    }
    pub fn only(&mut self, pid: u32) { self.only = Some(pid); }
    fn front(&self) -> Option<Front> {
        match self.only { Some(p) => of_program(p), None => front(&self.own, self.prefer) }
    }
    /// Everything that takes a while the first time.
    pub fn warm(&mut self) { if self.apps.is_empty() { self.apps = apps::installed(); } let _ = self.observe(); }
    pub fn program_count(&self) -> usize { self.apps.len() }

    fn element(&self, n: &Node) -> Res<&Element> { self.elements.get(&n.key).ok_or(Fault::Stale("The control is not there any more.".into())) }
    /// What was opened may come up behind other windows: it is found and brought to the front. It is known by what Windows
    /// itself says about the program, never by the title of a window: anybody can write anything there.
    fn follow(&mut self) {
        let Some(o) = &self.opening else { return };
        let want = opendive_core::matcher::plain(&o.name).replace(' ', "");
        let hit = real_windows(&self.own).into_iter().find(|h| {
            let new = !o.before.contains(&(h.0 as i64));
            let d = describe(*h);
            let app = opendive_core::matcher::plain(&d.app).replace(' ', "");
            let sure = apps::is_it(&o.id, *h, d.pid, &d.app);
            // a website: only a window that is new or shows something else than before is surely the right one
            if o.web { return sure && (new || self.page.as_ref().is_some_and(|(old, at)| old.iter().any(|(i, t)| *i == h.0 as i64 && *t != d.title) || (now_us() - at > 4_000_000 && self.browsers(&o.id) == 1))) }
            (sure && (new || unsafe { GetForegroundWindow() } == *h)) || (new && !sure && app.len() > 2 && (want.contains(&app) || app.contains(&want)))
        });
        if let Some(h) = hit { raise(h); self.prefer = Some(h); self.there = Some(h.0 as i64); self.opening = None; }
    }
    fn browsers(&self, id: &str) -> usize { real_windows(&self.own).into_iter().filter(|h| { let d = describe(*h); apps::is_it(id, *h, d.pid, &d.app) }).count() }
    fn front_is(&self, window: i64) -> Res<()> {
        if raise(hwnd(window)) { Ok(()) } else { Err(Fault::Denied("Windows did not let me bring the window to the front.".into())) }
    }
    /// A real click, only where this very window is under the pointer.
    fn press(&self, window: i64, r: Rect, permit: &Permit) -> Res<()> { let (x, y) = self.reach(window, r)?; input::click(x, y, permit) }
    fn reach(&self, window: i64, r: Rect) -> Res<(i32, i32)> {
        let (x, y) = r.center();
        let main = hwnd(window);
        if self.front().is_none_or(|f| f.main != main) { return Err(Fault::Stale("Another window came to the front.".into())); }
        if !raise(main) { return Err(Fault::Denied("Windows did not let me bring the window to the front.".into())); }
        let under = unsafe { WindowFromPoint(POINT { x, y }) };
        if r.is_empty() || under.is_invalid() || pid(under) != pid(main) && unsafe { GetAncestor(under, GA_ROOT) } != main { return Err(Fault::Stale("Something lies over the control.".into())); }
        Ok((x, y))
    }
    /// Brings the last look up to date with only what Windows says has changed. Nothing when that is not surely enough.
    fn patch(&mut self, f: &Front, news: &[(i64, u32)], at_us: u64) -> Option<Snapshot> {
        let mut last = self.last.take()?;
        if at_us - last.full_us > TRUST_US || !f.popups.is_empty() || last.snap.window.handle != f.main.0 as i64 { return None }
        let mut changed: Vec<i64> = Vec::new();
        for (h, e) in news {
            let w = hwnd(*h);
            let gone = unsafe { !IsWindow(Some(w)).as_bool() };
            if *h == f.main.0 as i64 {
                // that children came, went or have the focus is told by the children themselves
                if matches!(*e, EVENT_OBJECT_REORDER | EVENT_OBJECT_FOCUS | EVENT_OBJECT_NAMECHANGE | EVENT_SYSTEM_FOREGROUND) { continue }
                return None;
            }
            if !gone && unsafe { GetAncestor(w, GA_ROOT) } != f.main { if pid(w) == pid(f.main) { return None } continue }
            if gone && !last.owner.contains(h) { continue }
            if !changed.contains(h) { changed.push(*h) }
        }
        for h in changed {
            // a control with parts of its own, such as a list or a web page, is more than one line
            if last.owner.iter().filter(|o| **o == h).count() > 1 || unsafe { GetWindow(hwnd(h), GW_CHILD) }.is_ok_and(|c| !c.is_invalid()) { return None }
            let old = last.owner.iter().position(|o| *o == h);
            let now = unsafe {
                if !IsWindow(Some(hwnd(h))).as_bool() || !IsWindowVisible(hwnd(h)).as_bool() { None }
                else { let l = self.ui.ElementFromHandle(hwnd(h)).and_then(|e| e.FindAllBuildCache(TreeScope_Subtree, &self.shown, &self.want)).ok()?; match l.Length().ok()? { 0 => None, 1 => l.GetElement(0).ok(), _ => return None } }
            };
            match (old, now) {
                (Some(i), None) => { let k = last.snap.nodes.remove(i).key; last.owner.remove(i); self.elements.remove(&k); }
                (None, None) => {}
                (at, Some(e)) => {
                    let mut key = at.map(|i| last.snap.nodes[i].key.clone()).unwrap_or_else(|| unsafe { base(&e) });
                    if at.is_none() { let first = key.clone(); let mut n = 2; while self.elements.contains_key(&key) { key = format!("{first}:{n}"); n += 1 } }
                    let x = unsafe { node(&e, key.clone(), 0) }?;
                    self.elements.insert(key, e);
                    match at { Some(i) => last.snap.nodes[i] = x, None => { last.snap.nodes.push(x); last.owner.push(h) } }
                }
            }
        }
        for (i, n) in last.snap.nodes.iter_mut().enumerate() { n.id = i as u32 + 1 }
        last.snap.at_us = at_us;
        last.snap.window = describe(f.main);
        if last.snap.window.pid == 0 { return None }
        last.snap.rect = rect(f.main);
        let s = last.snap.clone();
        self.last = Some(last);
        Some(s)
    }
    fn window_called(&self, name: &str) -> Res<HWND> {
        let want = opendive_core::matcher::plain(name);
        real_windows(&self.own).into_iter().find(|h| { let d = describe(*h); !want.is_empty() && (opendive_core::matcher::plain(&d.title).contains(&want) || opendive_core::matcher::plain(&d.app).contains(&want)) })
            .ok_or(Fault::Unsupported(format!("No open window is called {name}.")))
    }
    pub fn camera(&mut self) -> Option<&mut Camera> { if self.camera.is_none() { self.camera = Some(Camera::new()); } self.camera.as_mut() }
    pub fn reader(&mut self) -> Option<&Reader> { if self.reader.is_none() { self.reader = Reader::new(); } self.reader.as_ref() }
    pub fn read_area(&mut self, area: Rect) -> Vec<Node> {
        let Some(shot) = self.camera().and_then(|c| c.shot(area)) else { return vec![] };
        self.reader().map(|r| r.read(&shot)).unwrap_or_default()
    }
}
fn click_with(e: &Element, role: Role) -> Option<(&'static str, Job)> {
    unsafe {
        macro_rules! way { ($id:expr, $t:ty, $how:expr, $f:expr) => { if let Ok(p) = e.GetCurrentPatternAs::<$t>($id) { let p = Sent(p); let f: fn(&$t) -> windows::core::Result<()> = $f; return Some(($how, Box::new(move || { let p = p; f(&p.0) }))) } } }
        if matches!(role, Role::CheckBox) { way!(UIA_TogglePatternId, IUIAutomationTogglePattern, "toggle", |p| p.Toggle()); }
        if matches!(role, Role::Radio | Role::Tab | Role::ListItem | Role::TreeItem) { way!(UIA_SelectionItemPatternId, IUIAutomationSelectionItemPattern, "select", |p| p.Select()); }
        way!(UIA_InvokePatternId, IUIAutomationInvokePattern, "invoke", |p| p.Invoke());
        way!(UIA_ExpandCollapsePatternId, IUIAutomationExpandCollapsePattern, "expand", |p| if p.CurrentExpandCollapseState()? == ExpandCollapseState_Expanded { p.Collapse() } else { p.Expand() });
        way!(UIA_TogglePatternId, IUIAutomationTogglePattern, "toggle", |p| p.Toggle());
        way!(UIA_SelectionItemPatternId, IUIAutomationSelectionItemPattern, "select", |p| p.Select());
        None
    }
}
impl Platform for Desktop {
    fn observe(&mut self) -> Res<Snapshot> {
        let at_us = now_us();
        self.seen = hooks::beat(); // before looking, so that a change during the look wakes the next wait
        let news = hooks::news();
        self.follow();
        let mut f = self.front();
        // while one window closes and the next takes its place there is none for a moment
        for _ in 0..30 { if f.as_ref().is_some_and(|f| pid(f.main) != 0) { break } std::thread::sleep(Duration::from_millis(5)); f = self.front(); }
        // An empty desktop is a place to begin too: programs and websites can be opened from it.
        let Some(f) = f else { self.last = None; self.elements.clear(); return Ok(Snapshot { revision: 0, at_us, window: WindowRef { title: "the desktop".into(), ..Default::default() }, rect: Rect::default(), nodes: vec![] }) };
        if let Some(s) = news.and_then(|n| self.patch(&f, &n, at_us)) { return Ok(s) }
        self.last = None;
        self.elements.clear();
        let (mut nodes, mut owner, mut of) = (Vec::with_capacity(256), Vec::with_capacity(256), 0);
        let mut count: HashMap<String, u32> = HashMap::new();
        unsafe {
            for h in f.popups.iter().chain([&f.main]) {
                let list = self.ui.ElementFromHandle(*h).and_then(|e| e.FindAllBuildCache(TreeScope_Subtree, &self.shown, &self.want));
                let Ok(list) = list else { if *h == f.main { return Err(Fault::Stale("The window does not answer.".into())) } continue };
                for i in 0..list.Length().unwrap_or(0).min(4000) {
                    let Ok(e) = list.GetElement(i) else { continue };
                    if let Some(h) = number(&e, UIA_NativeWindowHandlePropertyId).filter(|h| *h != 0) { of = h as i64 }
                    let base = base(&e);
                    let n = count.entry(base.clone()).or_default();
                    *n += 1;
                    let key = if *n == 1 { base } else { format!("{base}:{n}") };
                    if let Some(x) = node(&e, key.clone(), nodes.len() as u32 + 1) { if !x.rect.is_empty() { nodes.push(x); owner.push(of); self.elements.insert(key, e); } }
                }
            }
        }
        let window = describe(f.main);
        if window.pid == 0 { return Err(Fault::Stale("The window has just closed.".into())) }
        let snap = Snapshot { revision: 0, at_us, window, rect: rect(f.main), nodes };
        if f.popups.is_empty() { self.last = Some(Last { snap: snap.clone(), owner, full_us: at_us }) }
        Ok(snap)
    }
    fn doubt(&mut self) { self.last = None }
    fn read(&mut self, n: &Node) -> Res<Node> {
        self.seen = hooks::beat();
        unsafe { self.element(n)?.BuildUpdatedCache(&self.want).map_err(fault).and_then(|e| node(&e, n.key.clone(), n.id).ok_or(Fault::Stale("The control is gone.".into()))) }
    }
    fn act(&mut self, window: i64, n: &Node, op: Op, value: Option<&str>, permit: &Permit) -> Res<Receipt> {
        if !opendive_core::matcher::fits(op, n) && op != Op::Scroll { return Err(Fault::Unsupported(format!("\"{}\" cannot take this.", n.name))) }
        hooks::mark(n.rect);
        if n.source == Source::Ocr { let t = now_us(); let (x, y) = self.reach(window, n.rect)?; match op { Op::DoubleClick => input::double(x, y, permit)?, Op::RightClick => input::right(x, y, permit)?, _ => input::click(x, y, permit)? } return Ok(Receipt { how: "real click", dispatch_us: now_us() - t }) }
        if op == Op::Scroll { self.front_is(window)?; let t = now_us(); let (x, y) = n.rect.center(); input::wheel(x, y, value != Some("up"), permit)?; return Ok(Receipt { how: "wheel", dispatch_us: now_us() - t }) }
        let e = self.element(n)?.clone();
        // One last look at this very control: it may have changed since the window was read.
        let now = self.read(n)?;
        if now.name != n.name || now.role != n.role || now.secret != n.secret { return Err(Fault::Stale(format!("\"{}\" has changed.", n.name))) }
        if !now.enabled { return Err(Fault::Stale(format!("\"{}\" is switched off now.", n.name))) }
        if matches!(op, Op::DoubleClick | Op::RightClick) {
            let (x, y) = self.reach(window, n.rect)?;
            let t = now_us();
            if op == Op::DoubleClick { input::double(x, y, permit)? } else { input::right(x, y, permit)? }
            return Ok(Receipt { how: "real click", dispatch_us: now_us() - t });
        }
        if op == Op::SetValue {
            let text = value.unwrap_or_default();
            unsafe {
                if let Ok(p) = e.GetCurrentPatternAs::<IUIAutomationRangeValuePattern>(UIA_RangeValuePatternId) {
                    if let Ok(v) = text.trim().trim_end_matches('%').parse::<f64>() { permit.pass()?; let t = now_us(); if p.SetValue(v).is_ok() { return Ok(Receipt { how: "set value", dispatch_us: now_us() - t }) } }
                }
                if let Ok(p) = e.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
                    if !p.CurrentIsReadOnly().map(|b| b.as_bool()).unwrap_or(true) {
                        permit.pass()?;
                        let t = now_us();
                        if p.SetValue(&BSTR::from(text)).is_ok() { return Ok(Receipt { how: "set value", dispatch_us: now_us() - t }) }
                    }
                }
                // an editor that takes only keys: everything in it is replaced
                let main = self.front().ok_or(Fault::Stale("There is no window.".into()))?.main;
                self.front_is(main.0 as i64)?;
                e.SetFocus().map_err(fault)?;
                let t = now_us();
                input::chord("ctrl+a", permit)?;
                input::text(text, permit, || GetForegroundWindow() == main)?;
                return Ok(Receipt { how: "typed", dispatch_us: now_us() - t });
            }
        }
        if op == Op::Click && matches!(n.role, Role::Edit | Role::Document) { permit.pass()?; let t = now_us(); unsafe { e.SetFocus().map_err(fault)? }; return Ok(Receipt { how: "focus", dispatch_us: now_us() - t }) }
        if let Some((how, job)) = click_with(&e, if op == Op::Toggle { Role::CheckBox } else { n.role }) {
            permit.pass()?;
            let t = now_us();
            match self.hand.run(job, permit) { Ok(()) => return Ok(Receipt { how, dispatch_us: now_us() - t }), Err(Fault::Unsupported(_)) => {} Err(f) => return Err(f) }
        }
        let t = now_us();
        self.press(window, n.rect, permit)?;
        Ok(Receipt { how: "real click", dispatch_us: now_us() - t })
    }
    fn keys(&mut self, window: i64, chord: &str, permit: &Permit) -> Res<Receipt> {
        if window != 0 { self.front_is(window)?; }
        let t = now_us();
        input::chord(chord, permit)?;
        Ok(Receipt { how: "keys", dispatch_us: now_us() - t })
    }
    fn text(&mut self, window: i64, text: &str, permit: &Permit) -> Res<Receipt> {
        self.front_is(window)?;
        let t = now_us();
        input::text(text, permit, || unsafe { GetForegroundWindow() } == hwnd(window))?;
        Ok(Receipt { how: "typed", dispatch_us: now_us() - t })
    }
    fn known_as(&mut self, op: Op, name: &str) -> Res<Vec<String>> {
        if op == Op::OpenUrl { let b = apps::browser().unwrap_or_default().to_lowercase(); return Ok(vec![b.rsplit('\\').next().unwrap_or(&b).trim_end_matches(".exe").to_string()]) }
        if op == Op::FocusWindow { let d = describe(self.window_called(name)?); return Ok(vec![d.app]) }
        if self.apps.is_empty() { self.apps = apps::installed(); }
        let app = apps::pick(&self.apps, name)?;
        Ok(vec![app.name.to_lowercase(), app.id.to_lowercase()])
    }
    fn arrived(&mut self, now: &Snapshot, _: &str) -> bool {
        if self.there != Some(now.window.handle) { return false }
        true
    }
    fn open_url(&mut self, url: &str, permit: &Permit) -> Res<Receipt> {
        let id = apps::browser().ok_or(Fault::Unsupported("Windows has no browser set for websites.".into()))?;
        permit.pass()?;
        let t = now_us();
        let before: Vec<i64> = real_windows(&self.own).iter().map(|h| h.0 as i64).collect();
        self.page = Some((before.iter().map(|h| (*h, title(hwnd(*h)))).collect(), t));
        apps::visit(url)?;
        self.there = None;
        let name = id.rsplit('\\').next().unwrap_or(&id).trim_end_matches(".exe").to_string();
        self.opening = Some(Opening { name, id, before, web: true });
        Ok(Receipt { how: "browser", dispatch_us: now_us() - t })
    }
    fn window(&mut self, window: i64, how: &str, permit: &Permit) -> Res<Receipt> {
        let h = hwnd(window);
        if window == 0 || unsafe { !IsWindow(Some(h)).as_bool() } { return Err(Fault::Stale("There is no window in front.".into())) }
        permit.pass()?;
        let t = now_us();
        unsafe {
            match how {
                "minimize" => { let _ = ShowWindowAsync(h, SW_MINIMIZE); }
                "maximize" => { let _ = ShowWindowAsync(h, SW_MAXIMIZE); }
                "restore" => { let _ = ShowWindowAsync(h, SW_RESTORE); }
                // the program can still ask whether to save
                "close" => PostMessageW(Some(h), WM_CLOSE, WPARAM(0), LPARAM(0)).map_err(fault)?,
                _ => return Err(Fault::Unsupported("A window can be made small, large, restored or closed.".into())),
            }
        }
        Ok(Receipt { how: "window", dispatch_us: now_us() - t })
    }
    fn drag(&mut self, window: i64, from: &Node, to: &Node, permit: &Permit) -> Res<Receipt> {
        for r in [from.rect, to.rect] { self.reach(window, r)?; }
        hooks::mark(from.rect);
        let t = now_us();
        input::drag(from.rect.center(), to.rect.center(), permit)?;
        Ok(Receipt { how: "drag", dispatch_us: now_us() - t })
    }
    fn point(&mut self, at: Rect) { hooks::mark(at) }
    fn open_app(&mut self, name: &str, permit: &Permit) -> Res<Receipt> {
        if self.apps.is_empty() { self.apps = apps::installed(); }
        let app = apps::pick(&self.apps, name)?;
        permit.pass()?;
        let t = now_us();
        let before = real_windows(&self.own).iter().map(|h| h.0 as i64).collect();
        apps::launch(app)?;
        self.there = None;
        self.opening = Some(Opening { name: app.name.clone(), id: app.id.clone(), before, web: false });
        self.page = None;
        Ok(Receipt { how: "start menu", dispatch_us: now_us() - t })
    }
    fn focus_window(&mut self, name: &str, permit: &Permit) -> Res<Receipt> {
        let hit = self.window_called(name)?;
        permit.pass()?;
        let t = now_us();
        self.front_is(hit.0 as i64)?;
        self.prefer = Some(hit);
        self.there = Some(hit.0 as i64);
        Ok(Receipt { how: "window", dispatch_us: now_us() - t })
    }
    fn wait_change(&mut self, ms: u64) -> bool { hooks::wait(self.seen, Duration::from_millis(ms)) }
    fn read_pixels(&mut self, s: &Snapshot) -> Vec<Node> {
        let first = s.nodes.len() as u32 + 1;
        let mut list = self.read_area(s.rect);
        // what the app describes itself is better than what was read from its picture
        list.retain(|o| { let (x, y) = o.rect.center(); !s.nodes.iter().any(|n| n.role.actionable() && n.rect.contains(x, y) && n.rect.h < 80) });
        for (i, n) in list.iter_mut().enumerate() { n.id = first + i as u32; }
        list
    }
    fn picture(&mut self, area: Rect, max_side: u32) -> Option<Vec<u8>> { self.camera()?.shot(area).map(|s| s.shrink(max_side).bmp()) }
}
