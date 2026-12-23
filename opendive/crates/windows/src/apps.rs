//! Installed programs by the name the Start menu shows. Only those can be opened: no paths, no arguments, no commands.
use opendive_core::{matcher::plain, Fault, Res};
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::{Foundation::{CloseHandle, HWND}, Storage::{EnhancedStorage::PKEY_AppUserModel_ID, Packaging::Appx::GetApplicationUserModelId}, System::{Com::CoTaskMemFree, Threading::*}, UI::{Shell::{PropertiesSystem::*, *}, WindowsAndMessaging::SW_SHOWNORMAL}};

pub struct App { pub name: String, pub id: String }
pub fn installed() -> Vec<App> {
    let mut out = Vec::new();
    unsafe {
        let Ok(folder) = SHGetKnownFolderItem::<IShellItem>(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None) else { return out };
        let Ok(list) = folder.BindToHandler::<_, IEnumShellItems>(None, &BHID_EnumItems) else { return out };
        loop {
            let (mut items, mut n) = ([const { None }; 16], 0);
            if list.Next(&mut items, Some(&mut n)).is_err() || n == 0 { break; }
            for i in items.iter().take(n as usize).flatten() {
                let text = |k| i.GetDisplayName(k).ok().map(|p| { let s = p.to_string().unwrap_or_default(); CoTaskMemFree(Some(p.0 as _)); s }).unwrap_or_default();
                out.push(App { name: text(SIGDN_NORMALDISPLAY), id: text(SIGDN_PARENTRELATIVEPARSING) });
            }
        }
    }
    out
}
pub fn pick<'a>(list: &'a [App], name: &str) -> Res<&'a App> {
    let want = plain(name);
    // what people say, where the menu calls it differently
    let want = match want.as_str() { "chrome" => "google chrome", "vscode" | "vs code" => "visual studio code", "edge" => "microsoft edge", "calc" => "calculator", "explorer" | "files" => "file explorer", x => x }.to_string();
    let helper = |n: &str| ["uninstall", "help", "readme", "documentation", "website", "manual"].iter().any(|w| n.contains(w));
    let best = list.iter().filter_map(|a| {
        let n = plain(&a.name);
        let s = if n == want { 100 } else if want.len() < 3 || helper(&n) { 0 } else if n.starts_with(&format!("{want} ")) { 80 } else if format!(" {n} ").contains(&format!(" {want} ")) { 60 } else { 0 };
        (s > 0).then_some((s, -(n.len() as i32), a))
    }).max_by_key(|x| (x.0, x.1));
    best.map(|b| b.2).ok_or(Fault::Unsupported(format!("There is no installed program called {name}.")))
}
/// Whether a window belongs to the program of this Start menu entry: by the entry's id, which Windows keeps for the window or
/// its process, or by the file that the entry starts.
pub fn is_it(id: &str, h: HWND, pid: u32, program: &str) -> bool {
    unsafe {
        if let Ok(store) = SHGetPropertyStoreForWindow::<IPropertyStore>(h) {
            if let Ok(v) = store.GetValue(&PKEY_AppUserModel_ID) { let own = v.to_string(); if !own.is_empty() && own.eq_ignore_ascii_case(id) { return true; } }
        }
        if let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let (mut b, mut n) = ([0u16; 512], 512u32);
            let ok = GetApplicationUserModelId(p, &mut n, Some(windows::core::PWSTR(b.as_mut_ptr()))).is_ok();
            let _ = CloseHandle(p);
            if ok && String::from_utf16_lossy(&b[..n.saturating_sub(1) as usize]).eq_ignore_ascii_case(id) { return true; }
        }
    }
    let file = id.rsplit('\\').next().unwrap_or("").to_lowercase();
    file.strip_suffix(".exe").is_some_and(|f| f == program)
}
/// The program that opens websites, with its whole path.
pub fn browser() -> Option<String> {
    let (mut b, mut n) = ([0u16; 1024], 1024u32);
    unsafe { AssocQueryStringW(ASSOCF_IS_PROTOCOL, ASSOCSTR_EXECUTABLE, windows::core::w!("https"), windows::core::w!("open"), Some(windows::core::PWSTR(b.as_mut_ptr())), &mut n) }.ok().ok()?;
    Some(String::from_utf16_lossy(&b[..n.saturating_sub(1) as usize])).filter(|s| !s.is_empty())
}
/// Only for addresses that `grammar::host` has accepted.
pub fn visit(url: &str) -> Res<()> {
    if opendive_core::grammar::host(url).is_none() { return Err(Fault::Denied("Only https addresses can be opened.".into())) }
    let r = unsafe { ShellExecuteW(None, windows::core::w!("open"), &HSTRING::from(url), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    if r.0 as isize > 32 { Ok(()) } else { Err(Fault::Failed("The browser did not open.".into())) }
}
pub fn launch(app: &App) -> Res<()> {
    let target = HSTRING::from(format!("shell:AppsFolder\\{}", app.id));
    let r = unsafe { ShellExecuteW(None, windows::core::w!("open"), &target, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    if r.0 as isize > 32 { Ok(()) } else { Err(Fault::Failed(format!("{} did not open.", app.name))) }
}
