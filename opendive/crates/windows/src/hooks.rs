//! One thread that listens: to changes on the screen, so that nobody has to look again and again, and, only while a task
//! runs, to the person's own mouse and keys, so that they can take over at any moment. It keeps nothing of what it hears.
use crate::{input::MARK, windows_list::pid};
use opendive_core::gate::{Gate, Why};
use opendive_protocol::{clock::now_us, Rect};
use std::sync::{atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering::SeqCst}, Condvar, Mutex, OnceLock};
use std::time::Duration;
use windows::core::w;
use windows::Win32::{Foundation::*, Graphics::Gdi::*, System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId}, UI::{Accessibility::*, WindowsAndMessaging::*}};

struct Ears { gate: Gate, own: Vec<u32>, frame: AtomicI64 }
static EARS: OnceLock<Ears> = OnceLock::new();
static THREAD: AtomicU32 = AtomicU32::new(0);
/// false: the person is meant to use the computer, and only Esc twice stops
static TAKEOVER: AtomicBool = AtomicBool::new(true);
static ACTIVE: AtomicBool = AtomicBool::new(false);
static SINCE: AtomicU64 = AtomicU64::new(0);
static BEAT: Mutex<u64> = Mutex::new(0);
static BELL: Condvar = Condvar::new();
static ESC: AtomicU64 = AtomicU64::new(0);
static MOVED: Mutex<(u64, i32, i32)> = Mutex::new((0, 0, 0));
const LISTEN: u32 = WM_APP + 1;
const REST: u32 = WM_APP + 2;
const FRAME: u32 = WM_APP + 3;

/// Which programs belong to OpenDive; input there is no takeover.
pub fn start(gate: Gate, own: Vec<u32>) {
    if EARS.set(Ears { gate, own, frame: AtomicI64::new(0) }).is_err() { return; }
    let (ready, wait) = std::sync::mpsc::channel();
    std::thread::Builder::new().name("ears".into()).spawn(move || unsafe {
        let _ = windows::Win32::UI::HiDpi::SetThreadDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        THREAD.store(GetCurrentThreadId(), SeqCst);
        let mut m = MSG::default();
        let _ = PeekMessageW(&mut m, None, 0, 0, PM_NOREMOVE); // makes the queue
        let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
        let hooks = [SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_DIALOGEND, None, Some(changed), 0, 0, flags),
            SetWinEventHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_INVOKED, None, Some(changed), 0, 0, flags)];
        frame_window();
        let _ = ready.send(());
        let mut listening: Vec<HHOOK> = Vec::new();
        while GetMessageW(&mut m, None, 0, 0).as_bool() {
            match (m.hwnd.is_invalid(), m.message) {
                (true, LISTEN) if listening.is_empty() => {
                    let me = GetModuleHandleW(None).ok().map(|h| HINSTANCE(h.0));
                    listening = [SetWindowsHookExW(WH_KEYBOARD_LL, Some(keys), me, 0), SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), me, 0)].into_iter().flatten().collect();
                }
                (true, REST) => { for h in listening.drain(..) { let _ = UnhookWindowsHookEx(h); } show(None); }
                (true, FRAME) => { let r = Box::from_raw(m.lParam.0 as *mut Rect); show(Some(*r)); }
                _ => { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
            }
        }
        for h in hooks { let _ = UnhookWinEvent(h); }
    }).expect("a thread");
    let _ = wait.recv();
}
/// The person's input counts from now on, or no longer.
pub fn listen(on: bool) { listen_for(on, true) }
pub fn listen_for(on: bool, takeover: bool) {
    TAKEOVER.store(takeover, SeqCst);
    SINCE.store(now_us(), SeqCst);
    if let Ok(mut m) = MOVED.lock() { m.0 = 0; }
    ACTIVE.store(on, SeqCst);
    unsafe { let _ = PostThreadMessageW(THREAD.load(SeqCst), if on { LISTEN } else { REST }, WPARAM(0), LPARAM(0)); }
}
/// Marks what is about to be used. The mark takes no clicks and is not in pictures of the screen.
pub fn mark(r: Rect) {
    let b = Box::into_raw(Box::new(r));
    unsafe { if PostThreadMessageW(THREAD.load(SeqCst), FRAME, WPARAM(0), LPARAM(b as isize)).is_err() { drop(Box::from_raw(b)); } }
}
pub fn beat() -> u64 { *BEAT.lock().unwrap_or_else(|e| e.into_inner()) }
/// Until something changed since `seen`. True when it did.
pub fn wait(seen: u64, time: Duration) -> bool {
    let b = BEAT.lock().unwrap_or_else(|e| e.into_inner());
    !BELL.wait_timeout_while(b, time, |b| *b == seen).unwrap_or_else(|e| e.into_inner()).1.timed_out()
}
/// Which windows and controls changed, until somebody takes the list. None: too many, look at everything.
static NEWS: Mutex<Option<Vec<(i64, u32)>>> = Mutex::new(None);
pub fn news() -> Option<Vec<(i64, u32)>> { NEWS.lock().unwrap_or_else(|e| e.into_inner()).replace(Vec::new()) }
unsafe extern "system" fn changed(_: HWINEVENTHOOK, e: u32, h: HWND, object: i32, _: i32, _: u32, _: u32) {
    if object == OBJID_CURSOR.0 || object == OBJID_CARET.0 { return; }
    { let mut n = NEWS.lock().unwrap_or_else(|e| e.into_inner()); if let Some(l) = n.as_mut() { let x = (h.0 as i64, e); if !l.contains(&x) { l.push(x) } if l.len() > 40 { *n = None } } }
    *BEAT.lock().unwrap_or_else(|e| e.into_inner()) += 1;
    BELL.notify_all();
}
fn stop(why: Why) { if ACTIVE.load(SeqCst) && (why == Why::Person || TAKEOVER.load(SeqCst)) { if let Some(e) = EARS.get() { e.gate.stop(why); } BELL.notify_all(); } }
fn ours(h: HWND) -> bool { EARS.get().is_some_and(|e| e.own.contains(&pid(h))) }
unsafe extern "system" fn keys(n: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        if n >= 0 && matches!(w.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN) {
            let k = &*(l.0 as *const KBDLLHOOKSTRUCT);
            if k.dwExtraInfo != MARK {
                // twice Escape stops everywhere, also in the window of X-RAY itself
                if k.vkCode == 0x1B { let now = now_us(); if now - ESC.swap(now, SeqCst) < 600_000 { stop(Why::Person); } }
                if !ours(GetForegroundWindow()) { stop(Why::Takeover); }
            }
        }
        CallNextHookEx(None, n, w, l)
    }
}
unsafe extern "system" fn mouse(n: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        if n >= 0 {
            let m = &*(l.0 as *const MSLLHOOKSTRUCT);
            if m.dwExtraInfo != MARK && !ours(WindowFromPoint(m.pt)) {
                if w.0 as u32 != WM_MOUSEMOVE { if matches!(w.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_MOUSEWHEEL) { stop(Why::Takeover); } }
                // the hand still leaves the Run button at first, and a nudge of the table is no takeover
                else if now_us() - SINCE.load(SeqCst) > 1_500_000 {
                    let mut at = MOVED.lock().unwrap_or_else(|e| e.into_inner());
                    let now = now_us();
                    if now - at.0 > 300_000 { *at = (now, m.pt.x, m.pt.y); }
                    else if (m.pt.x - at.1).abs() + (m.pt.y - at.2).abs() > 120 { stop(Why::Takeover); }
                }
            }
        }
        CallNextHookEx(None, n, w, l)
    }
}
const EMPTY: COLORREF = COLORREF(0x00FF00FF);
unsafe fn frame_window() {
    unsafe {
        let me = GetModuleHandleW(None).map(|h| HINSTANCE(h.0)).unwrap_or_default();
        let c = WNDCLASSW { lpfnWndProc: Some(paint), hInstance: me, lpszClassName: w!("OpenDiveMark"), hbrBackground: CreateSolidBrush(EMPTY), ..Default::default() };
        RegisterClassW(&c);
        let Ok(h) = CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, w!("OpenDiveMark"), w!(""), WS_POPUP, 0, 0, 1, 1, None, None, Some(me), None) else { return };
        let _ = SetLayeredWindowAttributes(h, EMPTY, 0, LWA_COLORKEY);
        let _ = SetWindowDisplayAffinity(h, WDA_EXCLUDEFROMCAPTURE);
        if let Some(e) = EARS.get() { e.frame.store(h.0 as i64, SeqCst); }
    }
}
unsafe fn show(r: Option<Rect>) {
    unsafe {
        let Some(h) = EARS.get().map(|e| HWND(e.frame.load(SeqCst) as *mut _)).filter(|h| !h.is_invalid()) else { return };
        match r {
            Some(r) if !r.is_empty() => {
                let _ = SetWindowPos(h, Some(HWND_TOPMOST), r.x - 4, r.y - 4, r.w + 8, r.h + 8, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                let _ = InvalidateRect(Some(h), None, true);
                SetTimer(Some(h), 1, 900, None);
            }
            _ => { let _ = ShowWindow(h, SW_HIDE); }
        }
    }
}
unsafe extern "system" fn paint(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        match m {
            WM_TIMER => { let _ = KillTimer(Some(h), 1); let _ = ShowWindow(h, SW_HIDE); LRESULT(0) }
            WM_PAINT => {
                let mut p = PAINTSTRUCT::default();
                let dc = BeginPaint(h, &mut p);
                let mut r = RECT::default();
                let _ = GetClientRect(h, &mut r);
                let blue = CreateSolidBrush(COLORREF(0x00FFA05E));
                for _ in 0..3 { FrameRect(dc, &r, blue); let _ = InflateRect(&mut r, -1, -1); }
                let _ = DeleteObject(blue.into());
                let _ = EndPaint(h, &p);
                LRESULT(0)
            }
            _ => DefWindowProcW(h, m, w, l),
        }
    }
}
