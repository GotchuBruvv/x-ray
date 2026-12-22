//! A window to practise on. It is the judge too: it notes itself when a target was shown and when it was really pressed,
//! on a clock that all programs share, and tells its state only when asked.
use std::{cell::RefCell, io::{BufRead, Write}};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::{Foundation::*, Graphics::Gdi::*, System::{LibraryLoader::GetModuleHandleW, Performance::*}, UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*}};

pub fn qpc_us() -> i64 { let (mut a, mut f) = (0, 1); unsafe { let _ = QueryPerformanceCounter(&mut a); let _ = QueryPerformanceFrequency(&mut f); } (a as i128 * 1_000_000 / f as i128) as i64 }
const LINE: u32 = WM_APP + 9;
#[derive(Default)]
struct State { main: HWND, target: HWND, title: HWND, notes: HWND, save: HWND, finish: HWND, dialog: HWND, status: HWND, drawn: Option<(RECT, String)>, page: i32, sent: u32, name: String }
thread_local! { static S: RefCell<State> = RefCell::default(); }
fn say(v: serde_json::Value) { let mut o = std::io::stdout().lock(); let _ = writeln!(o, "{v}"); let _ = o.flush(); }
fn text(h: HWND) -> String { let mut b = [0u16; 512]; let n = unsafe { GetWindowTextW(h, &mut b) }; String::from_utf16_lossy(&b[..n as usize]) }
fn set(h: HWND, t: &str) { unsafe { let _ = SetWindowTextW(h, &HSTRING::from(t)); } }
unsafe fn child(p: HWND, class: PCWSTR, name: &str, style: i32, r: (i32, i32, i32, i32), id: usize) -> HWND {
    unsafe {
        let h = CreateWindowExW(WINDOW_EX_STYLE(if style & 0x0080 != 0 && class == w!("EDIT") { 0x200 } else { 0 }), class, &HSTRING::from(name), WS_CHILD | WS_VISIBLE | WS_TABSTOP | WINDOW_STYLE(style as u32), r.0, r.1, r.2, r.3, Some(p), Some(HMENU(id as *mut _)), None, None).unwrap_or_default();
        SendMessageW(h, WM_SETFONT, Some(WPARAM(GetStockObject(DEFAULT_GUI_FONT).0 as usize)), Some(LPARAM(1)));
        h
    }
}
pub fn run() -> i32 {
    unsafe {
        let _ = windows::Win32::UI::HiDpi::SetProcessDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let me = GetModuleHandleW(None).map(|h| HINSTANCE(h.0)).unwrap_or_default();
        for (name, f) in [(w!("DivePractice"), main_proc as unsafe extern "system" fn(_, _, _, _) -> _), (w!("DiveDialog"), dialog_proc)] { RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(f), hInstance: me, lpszClassName: name, hbrBackground: HBRUSH(16 as *mut _), hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(), ..Default::default() }); }
        let h = CreateWindowExW(WS_EX_TOPMOST, w!("DivePractice"), w!("OpenDive practice window"), WS_OVERLAPPEDWINDOW | WS_VISIBLE, 80, 80, 760, 560, None, None, Some(me), None).unwrap_or_default();
        let _ = SetForegroundWindow(h);
        let raw = h.0 as isize;
        std::thread::spawn(move || {
            for l in std::io::stdin().lock().lines().map_while(Result::ok) { let b = Box::into_raw(Box::new(l)); let _ = PostMessageW(Some(HWND(raw as *mut _)), LINE, WPARAM(0), LPARAM(b as isize)); }
            let _ = PostMessageW(Some(HWND(raw as *mut _)), WM_CLOSE, WPARAM(0), LPARAM(0));
        });
        say(serde_json::json!({"ready": std::process::id()}));
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
    }
    0
}
unsafe extern "system" fn main_proc(h: HWND, m: u32, wp: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        match m {
            WM_CREATE => {
                let s = State {
                    main: h,
                    title: { child(h, w!("STATIC"), "Title", 0, (20, 24, 90, 20), 0); child(h, w!("EDIT"), "", 0x0080, (120, 20, 260, 26), 10) },
                    notes: { child(h, w!("STATIC"), "Notes", 0, (20, 60, 90, 20), 0); child(h, w!("EDIT"), "", 0x0080, (120, 56, 260, 26), 11) },
                    save: child(h, w!("BUTTON"), "Auto save", BS_AUTOCHECKBOX, (20, 100, 160, 26), 12),
                    finish: { child(h, w!("BUTTON"), "Start job", 0, (20, 140, 120, 32), 13); let f = child(h, w!("BUTTON"), "Finish job", 0, (150, 140, 120, 32), 14); let _ = EnableWindow(f, false); f },
                    status: { child(h, w!("BUTTON"), "Open details", 0, (280, 140, 120, 32), 15); child(h, w!("BUTTON"), "Next page", 0, (410, 140, 120, 32), 16); child(h, w!("BUTTON"), "Send report", 0, (540, 140, 120, 32), 17); child(h, w!("STATIC"), "Page 1", 0, (20, 185, 400, 20), 0) },
                    page: 1, ..Default::default()
                };
                S.with(|x| *x.borrow_mut() = s);
                return LRESULT(0);
            }
            LINE => { let line = *Box::from_raw(l.0 as *mut String); command(&line); return LRESULT(0) }
            WM_COMMAND if l.0 != 0 && (wp.0 >> 16) == 0 => {
                let id = wp.0 & 0xFFFF;
                if id == 99 { let at = qpc_us(); let name = S.with(|s| { let mut s = s.borrow_mut(); let _ = DestroyWindow(std::mem::take(&mut s.target)); s.name.clone() }); say(serde_json::json!({"pressed": at, "name": name})); }
                match id {
                    13 => { SetTimer(Some(h), 2, 300, None); }
                    14 => S.with(|s| set(s.borrow().status, "Job finished")),
                    15 => { let me = GetModuleHandleW(None).map(|h| HINSTANCE(h.0)).unwrap_or_default(); let d = CreateWindowExW(WS_EX_TOPMOST | WS_EX_DLGMODALFRAME, w!("DiveDialog"), w!("Details"), WS_POPUP | WS_CAPTION | WS_SYSMENU | WS_VISIBLE, 300, 260, 320, 180, Some(h), None, Some(me), None).unwrap_or_default(); child(d, w!("BUTTON"), "Close details", 0, (90, 70, 130, 32), 20); let _ = EnableWindow(h, false); S.with(|s| s.borrow_mut().dialog = d); }
                    16 => S.with(|s| { let mut s = s.borrow_mut(); s.page += 1; set(s.status, &format!("Page {}", s.page)) }),
                    17 => S.with(|s| s.borrow_mut().sent += 1),
                    _ => {}
                }
                return LRESULT(0);
            }
            WM_TIMER if wp.0 == 2 => { let _ = KillTimer(Some(h), 2); S.with(|s| { let _ = EnableWindow(s.borrow().finish, true); }); return LRESULT(0) }
            WM_PAINT => {
                let mut p = PAINTSTRUCT::default();
                let dc = BeginPaint(h, &mut p);
                S.with(|s| if let Some((r, t)) = &s.borrow().drawn {
                    let (mut r, b) = (*r, CreateSolidBrush(COLORREF(0x00A03C14)));
                    FillRect(dc, &r, b); let _ = DeleteObject(b.into());
                    let f = CreateFontW(26, 0, 0, 0, 600, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, 0, w!("Segoe UI"));
                    let old = SelectObject(dc, f.into());
                    SetBkMode(dc, TRANSPARENT); SetTextColor(dc, COLORREF(0x00FFFFFF));
                    DrawTextW(dc, &mut t.encode_utf16().collect::<Vec<_>>(), &mut r, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
                    SelectObject(dc, old); let _ = DeleteObject(f.into());
                });
                let _ = EndPaint(h, &p);
                return LRESULT(0);
            }
            WM_LBUTTONDOWN => {
                let at = qpc_us();
                let (x, y) = ((l.0 & 0xFFFF) as i16 as i32, (l.0 >> 16 & 0xFFFF) as i16 as i32);
                let hit = S.with(|s| { let mut s = s.borrow_mut(); if s.drawn.as_ref().is_some_and(|(r, _)| x >= r.left && x < r.right && y >= r.top && y < r.bottom) { s.drawn.take() } else { None } });
                say(match hit { Some((_, n)) => { let _ = InvalidateRect(Some(h), None, true); serde_json::json!({"pressed": at, "name": n}) } None => serde_json::json!({"missed": at}) });
                return LRESULT(0);
            }
            WM_DESTROY => { PostQuitMessage(0); return LRESULT(0) }
            _ => {}
        }
        DefWindowProcW(h, m, wp, l)
    }
}
unsafe extern "system" fn dialog_proc(h: HWND, m: u32, wp: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        if m == WM_CLOSE || (m == WM_COMMAND && wp.0 & 0xFFFF == 20) { S.with(|s| { let mut s = s.borrow_mut(); let _ = EnableWindow(s.main, true); s.dialog = HWND::default(); let _ = SetForegroundWindow(s.main); }); let _ = DestroyWindow(h); return LRESULT(0) }
        DefWindowProcW(h, m, wp, l)
    }
}
/// show NAME X Y | draw NAME X Y | state | reset
unsafe fn command(line: &str) {
    unsafe {
        let p: Vec<&str> = line.split('\t').collect();
        let place = || (p.get(2).and_then(|x| x.parse().ok()).unwrap_or(100), p.get(3).and_then(|x| x.parse().ok()).unwrap_or(260));
        match p[0] {
            "show" => { let (x, y) = place(); let main = S.with(|s| { let mut s = s.borrow_mut(); s.name = p[1].into(); s.main }); let t = child(main, w!("BUTTON"), p[1], 0, (x, y, 170, 40), 99); S.with(|s| s.borrow_mut().target = t); let _ = UpdateWindow(t); say(serde_json::json!({"shown": qpc_us()})) }
            "draw" => { let (x, y) = place(); let main = S.with(|s| { let mut s = s.borrow_mut(); s.drawn = Some((RECT { left: x, top: y, right: x + 220, bottom: y + 60 }, p[1].into())); s.main }); let _ = InvalidateRect(Some(main), None, true); let _ = UpdateWindow(main); say(serde_json::json!({"shown": qpc_us()})) }
            "state" => S.with(|s| { let s = s.borrow(); say(serde_json::json!({"state": {"title": text(s.title), "notes": text(s.notes), "auto_save": SendMessageW(s.save, BM_GETCHECK, None, None).0 == 1, "status": text(s.status), "page": s.page, "dialog": !s.dialog.is_invalid(), "sent": s.sent}})) }),
            "reset" => { let s = S.with(|s| { let mut s = s.borrow_mut(); s.page = 1; s.sent = 0; s.drawn = None; let t = std::mem::take(&mut s.target); (s.title, s.notes, s.save, s.finish, s.status, s.dialog, t, s.main) }); set(s.0, ""); set(s.1, ""); SendMessageW(s.2, BM_SETCHECK, Some(WPARAM(0)), None); let _ = EnableWindow(s.3, false); set(s.4, "Page 1"); if !s.5.is_invalid() { SendMessageW(s.5, WM_CLOSE, None, None); } if !s.6.is_invalid() { let _ = DestroyWindow(s.6); } let _ = InvalidateRect(Some(s.7), None, true); say(serde_json::json!({"reset": true})) }
            _ => {}
        }
    }
}
