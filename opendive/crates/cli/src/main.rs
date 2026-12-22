//! opendive serve | run "…" | look | doctor | fixture | bench
mod bench;
mod fixture;
mod serve;
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let rest: Vec<&str> = args.iter().skip(1).map(String::as_str).collect();
    keep_children();
    let _ = opendive_models::ADOPT.set(adopt);
    let code = match args.first().map(String::as_str) {
        Some("serve") => serve::serve(&rest),
        Some("run") => serve::once(&rest),
        Some("look") => serve::look(),
        Some("doctor") => serve::doctor(&rest),
        Some("fixture") => fixture::run(),
        Some("bench") => bench::run(&rest),
        _ => { eprintln!("opendive {} (experimental)\n\n  run [--dry-run] [--model FILE.json] \"open Notepad\"\n  look        what is seen in the front window\n  doctor      what this computer offers\n  bench       measures on a test window: micro | clicks | tasks [--model FILE.json]\n  serve       speaks JSON lines with an app around it", env!("CARGO_PKG_VERSION")); 2 }
    };
    std::process::exit(code);
}
/// A model server that OpenDive started ends with it, also when OpenDive is killed.
fn keep_children() {
    use windows::Win32::System::{JobObjects::*, Threading::GetCurrentProcess};
    unsafe {
        let Ok(job) = CreateJobObjectW(None, None) else { return };
        let mut i = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        // programs that the person asked to open are not children of this kind: they are started by the shell
        i.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
        let _ = JOB.set(job.0 as isize);
        let _ = SetInformationJobObject(job, JobObjectExtendedLimitInformation, &i as *const _ as *const _, size_of_val(&i) as u32);
        let _ = GetCurrentProcess();
    }
}
static JOB: std::sync::OnceLock<isize> = std::sync::OnceLock::new();
/// Puts one program under OpenDive's roof.
pub fn adopt(child: &std::process::Child) {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::{Foundation::HANDLE, System::JobObjects::AssignProcessToJobObject};
    if let Some(j) = JOB.get() { unsafe { let _ = AssignProcessToJobObject(HANDLE(*j as *mut _), HANDLE(child.as_raw_handle())); } }
}
