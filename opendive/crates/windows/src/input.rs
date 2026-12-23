//! Real keys and clicks, for what has no better way. Each carries a mark, so that the person's own input can be told apart.
use opendive_core::{gate::Permit, Fault, Res};
use windows::Win32::UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*};

pub const MARK: usize = 0x0D17E;

fn key(vk: u16, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: MARK } } }
}
fn mouse(x: i32, y: i32, data: i32, flags: MOUSE_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: x, dy: y, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: MARK } } }
}
fn send(list: &[INPUT]) -> Res<()> {
    let n = unsafe { SendInput(list, size_of::<INPUT>() as i32) };
    if n as usize == list.len() { Ok(()) } else { Err(Fault::Denied("Windows did not take the input. A program that runs as administrator may be in front.".into())) }
}
pub fn nothing() { let _ = send(&[key(0xFF, 0, KEYBD_EVENT_FLAGS(0)), key(0xFF, 0, KEYEVENTF_KEYUP)]); }

fn code(name: &str) -> Option<(u16, bool)> {
    Some(match name {
        "ctrl" => (0x11, false), "alt" => (0x12, false), "shift" => (0x10, false), "win" => (0x5B, true),
        "enter" => (0x0D, false), "tab" => (0x09, false), "esc" => (0x1B, false), "space" => (0x20, false), "backspace" => (0x08, false),
        "delete" => (0x2E, true), "insert" => (0x2D, true), "home" => (0x24, true), "end" => (0x23, true), "pageup" => (0x21, true), "pagedown" => (0x22, true),
        "left" => (0x25, true), "up" => (0x26, true), "right" => (0x27, true), "down" => (0x28, true),
        "volumeup" => (0xAF, true), "volumedown" => (0xAE, true), "mute" => (0xAD, true), "playpause" => (0xB3, true), "nexttrack" => (0xB0, true), "previoustrack" => (0xB1, true), "printscreen" => (0x2C, true),
        f if f.len() > 1 && f.starts_with('f') => (0x6F + f[1..].parse::<u16>().ok().filter(|n| (1..=12).contains(n))?, false),
        c => { let v = unsafe { VkKeyScanW(c.encode_utf16().next()?) }; if v == -1 { return None } ((v & 0xFF) as u16, false) }
    })
}
/// The whole chord goes in one call, so that nothing can come between and no key stays down.
pub fn chord(text: &str, permit: &Permit) -> Res<()> {
    let codes: Vec<_> = text.split('+').map(code).collect::<Option<_>>().ok_or(Fault::Unsupported(format!("There is no key {text}.")))?;
    let one = |&(vk, ext): &(u16, bool), up: bool| key(vk, 0, if ext { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS(0) } | if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) });
    let list: Vec<INPUT> = codes.iter().map(|c| one(c, false)).chain(codes.iter().rev().map(|c| one(c, true))).collect();
    permit.pass()?;
    send(&list)
}
/// `still` is asked before each part: the text must never go on in a window that came to the front meanwhile.
pub fn text(text: &str, permit: &Permit, still: impl Fn() -> bool) -> Res<()> {
    let text = text.replace("\r\n", "\n");
    let chars: Vec<char> = text.chars().collect();
    for part in chars.chunks(40) {
        let mut list = Vec::with_capacity(part.len() * 2);
        for c in part {
            if *c == '\n' { list.push(key(0x0D, 0, KEYBD_EVENT_FLAGS(0))); list.push(key(0x0D, 0, KEYEVENTF_KEYUP)); continue; }
            for u in c.encode_utf16(&mut [0; 2]) { list.push(key(0, *u, KEYEVENTF_UNICODE)); list.push(key(0, *u, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)); }
        }
        permit.pass()?;
        if !still() { return Err(Fault::Stale("Another window came to the front while typing.".into())); }
        send(&list)?;
    }
    Ok(())
}
fn place(x: i32, y: i32) -> (i32, i32) {
    unsafe {
        let (vx, vy, vw, vh) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
        // the middle of the pixel, or rounding lands beside it
        ((((x - vx) as i64 * 65536 + 32768) / vw.max(1) as i64) as i32, (((y - vy) as i64 * 65536 + 32768) / vh.max(1) as i64) as i32)
    }
}
const AT: MOUSE_EVENT_FLAGS = MOUSE_EVENT_FLAGS(MOUSEEVENTF_ABSOLUTE.0 | MOUSEEVENTF_VIRTUALDESK.0 | MOUSEEVENTF_MOVE.0);
pub fn click(x: i32, y: i32, permit: &Permit) -> Res<()> {
    let (a, b) = place(x, y);
    let (down, up) = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) } else { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) };
    permit.pass()?;
    send(&[mouse(a, b, 0, AT), mouse(a, b, 0, AT | down), mouse(a, b, 0, AT | up)])
}
pub fn double(x: i32, y: i32, permit: &Permit) -> Res<()> { click(x, y, permit)?; click(x, y, permit) }
pub fn right(x: i32, y: i32, permit: &Permit) -> Res<()> {
    let (a, b) = place(x, y);
    let (down, up) = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) } else { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) };
    permit.pass()?;
    send(&[mouse(a, b, 0, AT), mouse(a, b, 0, AT | down), mouse(a, b, 0, AT | up)])
}
/// Programs start a drag only after real movement, so it goes in small steps. After a stop it is called off with Escape before
/// the button is let go, so that nothing is dropped.
pub fn drag(from: (i32, i32), to: (i32, i32), permit: &Permit) -> Res<()> {
    let (down, up) = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) } else { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) };
    let at = |t: i32| place(from.0 + (to.0 - from.0) * t / 12, from.1 + (to.1 - from.1) * t / 12);
    let (a, b) = at(0);
    permit.pass()?;
    send(&[mouse(a, b, 0, AT), mouse(a, b, 0, AT | down)])?;
    let mut r = Ok(());
    for t in 1..=12 {
        std::thread::sleep(std::time::Duration::from_millis(12));
        r = permit.pass().and_then(|()| { let (a, b) = at(t); send(&[mouse(a, b, 0, AT)]) });
        if r.is_err() { break }
    }
    if r.is_ok() { std::thread::sleep(std::time::Duration::from_millis(60)); r = permit.pass(); }
    if r.is_err() { let _ = send(&[key(0x1B, 0, KEYBD_EVENT_FLAGS(0)), key(0x1B, 0, KEYEVENTF_KEYUP)]); }
    // the button never stays down
    let let_go = send(&[mouse(0, 0, 0, up)]);
    r.and(let_go)
}
pub fn wheel(x: i32, y: i32, down: bool, permit: &Permit) -> Res<()> {
    let (a, b) = place(x, y);
    permit.pass()?;
    send(&[mouse(a, b, 0, AT), mouse(0, 0, if down { -480 } else { 480 }, MOUSEEVENTF_WHEEL)])
}
