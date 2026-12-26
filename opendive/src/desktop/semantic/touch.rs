//! X-RAY: what is under a point, and what has the keyboard, by name. Steps
//! come one after the other here, so the question has to be cheap: one thread
//! keeps UI Automation open. A program that does not answer costs that thread
//! and nothing else, because nobody waits longer than `PATIENCE` for it.
use std::{
    sync::{
        Mutex,
        mpsc::{Receiver, Sender, channel},
    },
    time::Duration,
};

use tokio::sync::oneshot;
use windows::Win32::{
    Foundation::POINT,
    System::{
        Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
        Threading::GetCurrentThreadId,
    },
    UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationElement, UIA_ButtonControlTypeId,
        UIA_CONTROLTYPE_ID, UIA_CheckBoxControlTypeId, UIA_ComboBoxControlTypeId,
        UIA_DataItemControlTypeId, UIA_DocumentControlTypeId, UIA_EditControlTypeId,
        UIA_HyperlinkControlTypeId, UIA_ListItemControlTypeId, UIA_MenuItemControlTypeId,
        UIA_RadioButtonControlTypeId, UIA_SplitButtonControlTypeId, UIA_TabItemControlTypeId,
        UIA_TreeItemControlTypeId,
    },
};

const PATIENCE: Duration = Duration::from_millis(250);
/// Threads that a stuck program may cost before this gives up for good.
const SPARE: u8 = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// A button or a line of a menu: pressing it does something.
    Press,
    /// A link: it does something, or leads to an article with a long name.
    Link,
    /// A box to tick.
    Tick,
    /// A line of a list or a tab: it is chosen or opened.
    Pick,
    /// One field for text.
    Field,
    /// A page of text.
    Page,
    Other,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Touched {
    pub kind: Kind,
    /// Never the content of a field, only what the field is called.
    pub name: String,
    /// File name of the program, in lower case.
    pub app: String,
    /// Inside a web page or a document, which names its own fields. Only found
    /// out for what has the keyboard.
    pub in_page: bool,
    /// A field for a password.
    pub secret: bool,
}

enum Ask {
    At(i32, i32, oneshot::Sender<Option<Touched>>),
    Focus(oneshot::Sender<Option<Touched>>),
    /// Whether what has the keyboard is a field for a password.
    Entry(oneshot::Sender<Option<super::uia::Reply>>),
}

struct Worker {
    asks: Option<Sender<Ask>>,
    lost: u8,
}
static WORKER: Mutex<Worker> = Mutex::new(Worker {
    asks: None,
    lost: 0,
});

pub async fn at(x: i32, y: i32) -> Option<Touched> {
    ask(|back| Ask::At(x, y, back)).await
}

pub async fn focused() -> Option<Touched> {
    ask(Ask::Focus).await
}

pub(super) async fn entry() -> Option<super::uia::Reply> {
    ask(Ask::Entry).await
}

/// Whether the keyboard writes into a field for a password now. None: nobody knows.
pub async fn protected() -> Option<bool> {
    match entry().await? {
        super::uia::Reply::Entry { protected, .. } => Some(protected),
        _ => None,
    }
}

async fn ask<T>(make: impl FnOnce(oneshot::Sender<Option<T>>) -> Ask) -> Option<T> {
    let (back, answer) = oneshot::channel();
    {
        let mut worker = WORKER.lock().unwrap();
        if worker.lost >= SPARE {
            return None;
        }
        if worker.asks.is_none() {
            let (asks, todo) = channel();
            std::thread::Builder::new()
                .name("opendive-touch".into())
                .spawn(move || work(&todo))
                .ok()?;
            worker.asks = Some(asks);
        }
        if worker.asks.as_ref()?.send(make(back)).is_err() {
            worker.asks = None;
            return None;
        }
    }
    match tokio::time::timeout(PATIENCE, answer).await {
        Ok(found) => found.ok().flatten(),
        Err(_) => {
            // Stuck in somebody else's program. It ends by itself if that ever answers.
            let mut worker = WORKER.lock().unwrap();
            if worker.asks.take().is_some() {
                worker.lost += 1;
            }
            None
        }
    }
}

fn work(todo: &Receiver<Ask>) {
    // The apartment lives as long as the thread, which only ends when it was given up.
    if unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_err() {
        return;
    }
    let Ok(uia) = (unsafe {
        CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
    }) else {
        return;
    };
    tracing::debug!(thread = unsafe { GetCurrentThreadId() }, "touch_ready");
    while let Ok(ask) = todo.recv() {
        match ask {
            Ask::At(x, y, back) => {
                let found = unsafe { uia.ElementFromPoint(POINT { x, y }) }.ok();
                let _ = back.send(found.and_then(|e| pressed(&uia, e)));
            }
            Ask::Entry(back) => {
                let _ = back.send(Some(super::uia::entry_on(&uia)));
            }
            Ask::Focus(back) => {
                let found = unsafe { uia.GetFocusedElement() }.ok();
                let _ = back.send(found.and_then(|e| {
                    let mut hit = touched(&e)?;
                    hit.in_page = hit.kind == Kind::Page || in_page(&uia, e);
                    Some(hit)
                }));
            }
        }
    }
    // Given up on earlier, and the program has answered after all.
    let mut worker = WORKER.lock().unwrap();
    worker.lost = worker.lost.saturating_sub(1);
}

/// When that cannot be found out, it counts as one.
fn in_page(uia: &IUIAutomation, mut element: IUIAutomationElement) -> bool {
    let Ok(walker) = (unsafe { uia.ControlViewWalker() }) else {
        return true;
    };
    for _ in 0..60 {
        let parent = match unsafe { walker.GetParentElement(&element) } {
            Ok(parent) => parent,
            // Without an error there is simply nothing above: the top. Otherwise nobody knows.
            Err(error) => return error.code().is_err(),
        };
        match unsafe { parent.CurrentControlType() } {
            Ok(id) if id == UIA_DocumentControlTypeId => return true,
            Ok(_) => element = parent,
            Err(_) => return true,
        }
    }
    true
}

/// The picture in a button is hit before the button: look a little further up.
fn pressed(uia: &IUIAutomation, hit: IUIAutomationElement) -> Option<Touched> {
    let first = touched(&hit)?;
    if first.kind != Kind::Other || first.secret {
        return Some(first);
    }
    let walker = unsafe { uia.ControlViewWalker() }.ok()?;
    let mut element = hit;
    for _ in 0..3 {
        let Ok(parent) = (unsafe { walker.GetParentElement(&element) }) else {
            break;
        };
        if let Some(found) = touched(&parent)
            && (found.secret
                || matches!(
                    found.kind,
                    Kind::Press | Kind::Link | Kind::Tick | Kind::Pick
                ))
        {
            return Some(found);
        }
        element = parent;
    }
    Some(first)
}

#[allow(non_upper_case_globals)] // the names that Windows gives them
fn kind(id: UIA_CONTROLTYPE_ID) -> Kind {
    match id {
        UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId | UIA_MenuItemControlTypeId => {
            Kind::Press
        }
        UIA_HyperlinkControlTypeId => Kind::Link,
        UIA_CheckBoxControlTypeId | UIA_RadioButtonControlTypeId => Kind::Tick,
        UIA_ListItemControlTypeId
        | UIA_TreeItemControlTypeId
        | UIA_DataItemControlTypeId
        | UIA_TabItemControlTypeId => Kind::Pick,
        UIA_EditControlTypeId | UIA_ComboBoxControlTypeId => Kind::Field,
        UIA_DocumentControlTypeId => Kind::Page,
        _ => Kind::Other,
    }
}

fn touched(element: &IUIAutomationElement) -> Option<Touched> {
    let kind = kind(unsafe { element.CurrentControlType() }.ok()?);
    let mut name = unsafe { element.CurrentName() }
        .map(|s| String::from_utf16_lossy(&s[..s.len().min(4000)]))
        .unwrap_or_default();
    // Some fields have their text as their name.
    if matches!(kind, Kind::Field | Kind::Page) && name.contains('\n') {
        name.clear();
    }
    let app = unsafe { element.CurrentProcessId() }
        .ok()
        .and_then(|id| crate::desktop::win32::process_name(id as u32))
        .unwrap_or_default()
        .to_lowercase();
    Some(Touched {
        kind,
        name,
        app,
        in_page: false,
        // Not known counts as one.
        secret: unsafe { element.CurrentIsPassword() }.map_or(true, |on| on.as_bool()),
    })
}
