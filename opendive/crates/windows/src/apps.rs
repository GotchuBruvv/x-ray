//! Installed programs by the name the Start menu shows. Only those can be opened: no paths, no arguments, no commands.
use opendive_core::{matcher::plain, Fault, Res};
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::{System::Com::CoTaskMemFree, UI::{Shell::*, WindowsAndMessaging::SW_SHOWNORMAL}};

pub struct App { pub name: String, id: String }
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
pub fn launch(app: &App) -> Res<()> {
    let target = HSTRING::from(format!("shell:AppsFolder\\{}", app.id));
    let r = unsafe { ShellExecuteW(None, windows::core::w!("open"), &target, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    if r.0 as isize > 32 { Ok(()) } else { Err(Fault::Failed(format!("{} did not open.", app.name))) }
}
