//! Which window is meant. OpenDive's own windows and those of the app around it never count.
use opendive_protocol::{Rect, WindowRef};
use windows::core::{BOOL, PWSTR};
use windows::Win32::{Foundation::*, Graphics::Dwm::*, System::Threading::*, UI::WindowsAndMessaging::*};

pub fn hwnd(h: i64) -> HWND { HWND(h as *mut _) }
pub fn pid(h: HWND) -> u32 { let mut p = 0; unsafe { GetWindowThreadProcessId(h, Some(&mut p)) }; p }
pub fn class(h: HWND) -> String { let mut b = [0u16; 128]; let n = unsafe { GetClassNameW(h, &mut b) }; String::from_utf16_lossy(&b[..n.max(0) as usize]) }
pub fn title(h: HWND) -> String { let mut b = [0u16; 512]; let n = unsafe { GetWindowTextW(h, &mut b) }; String::from_utf16_lossy(&b[..n.max(0) as usize]) }
pub fn rect(h: HWND) -> Rect {
    let mut r = RECT::default();
    unsafe { if DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut _, size_of::<RECT>() as u32).is_err() { let _ = GetWindowRect(h, &mut r); } }
    Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
}
/// File name of the program in lower case, without .exe.
pub fn program(pid: u32) -> String {
    unsafe {
        let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
        let (mut b, mut n) = ([0u16; 1024], 1024u32);
        let ok = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(b.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(p);
        if !ok { return String::new(); }
        let path = String::from_utf16_lossy(&b[..n as usize]).to_lowercase();
        path.rsplit('\\').next().unwrap_or("").trim_end_matches(".exe").to_string()
    }
}
/// Store apps live in a frame of another program: the one inside is meant.
fn inner_pid(h: HWND) -> u32 {
    let own = pid(h);
    if class(h) != "ApplicationFrameWindow" { return own; }
    let mut found = (own, own);
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        let f = unsafe { &mut *(l.0 as *mut (u32, u32)) };
        let p = pid(h);
        if p != f.0 { f.1 = p; return BOOL(0); }
        BOOL(1)
    }
    unsafe { let _ = EnumChildWindows(Some(h), Some(each), LPARAM(&mut found as *mut _ as isize)); }
    found.1
}
pub fn describe(h: HWND) -> WindowRef {
    let pid = inner_pid(h);
    WindowRef { handle: h.0 as i64, pid, app: program(pid), title: title(h) }
}
fn visible(h: HWND) -> bool {
    unsafe {
        if !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() { return false; }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4);
        cloaked == 0
    }
}
fn style(h: HWND) -> WINDOW_EX_STYLE { WINDOW_EX_STYLE(unsafe { GetWindowLongPtrW(h, GWL_EXSTYLE) } as u32) }
/// A window a person works in: with a title, and no bar, tip or overlay.
fn real(h: HWND) -> bool {
    let s = style(h);
    if s.contains(WS_EX_TOOLWINDOW) || s.contains(WS_EX_NOACTIVATE) || s.contains(WS_EX_TRANSPARENT) { return false; }
    let r = rect(h);
    visible(h) && r.w > 60 && r.h > 40 && !title(h).is_empty() && !matches!(class(h).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Windows.UI.Core.CoreWindow")
}
pub fn all() -> Vec<HWND> {
    let mut out: Vec<HWND> = Vec::with_capacity(64);
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL { unsafe { (*(l.0 as *mut Vec<HWND>)).push(h) }; BOOL(1) }
    unsafe { let _ = EnumWindows(Some(each), LPARAM(&mut out as *mut _ as isize)); }
    out
}
pub struct Front { pub main: HWND, /** menus and lists of the same program that lie above it */ pub popups: Vec<HWND> }
pub fn front(own: &[u32], prefer: Option<HWND>) -> Option<Front> {
    let list = all();
    let mine = |h: HWND| own.contains(&pid(h));
    let fore = unsafe { GetForegroundWindow() };
    // a menu can be the foreground window itself: then its owner is meant
    let root = |h: HWND| { let o = unsafe { GetAncestor(h, GA_ROOTOWNER) }; if real(h) || o.is_invalid() { h } else { o } };
    let main = if !fore.is_invalid() && !mine(fore) && real(root(fore)) { root(fore) }
        else if let Some(p) = prefer.filter(|p| real(*p)) { p }
        else { *list.iter().find(|h| real(**h) && !mine(**h))? };
    let p = pid(main);
    let popups = list.iter().take_while(|h| **h != main).copied().filter(|h| pid(*h) == p && visible(*h) && title(*h).is_empty() && !matches!(class(*h).as_str(), "tooltips_class32" | "SysShadow" | "IME" | "MSCTFIME UI")).filter(|h| { let r = rect(*h); r.w > 20 && r.h > 10 }).take(4).collect();
    Some(Front { main, popups })
}
pub fn of_program(p: u32) -> Option<Front> { all().into_iter().find(|h| pid(*h) == p && real(*h)).map(|main| Front { main, popups: vec![] }) }
pub fn real_windows(own: &[u32]) -> Vec<HWND> { all().into_iter().filter(|h| real(*h) && !own.contains(&pid(*h))).collect() }

/// Brings a window to the front. Windows allows it only to who had the last input, so a key that does nothing is sent first.
pub fn raise(h: HWND) -> bool {
    unsafe {
        if GetForegroundWindow() == h { return true; }
        if IsIconic(h).as_bool() { let _ = ShowWindow(h, SW_RESTORE); }
        if !SetForegroundWindow(h).as_bool() || GetForegroundWindow() != h {
            crate::input::nothing();
            let _ = SetForegroundWindow(h);
        }
        for _ in 0..20 { if GetForegroundWindow() == h { return true; } std::thread::sleep(std::time::Duration::from_millis(2)); }
        false
    }
}
