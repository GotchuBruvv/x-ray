//! Any program that reads a question and prints an answer. Slow to start, but it uses a subscription that is there already.
use opendive_core::{gate::Permit, prompt, Fault, PlanRequest, Planner, Res};
use opendive_protocol::{ModelUse, Step};
use std::{io::{Read, Write}, process::{Command as Run, Stdio}, time::{Duration, Instant}};

pub struct Command { program: String, args: Vec<String> }
impl Command { pub fn new(program: &str, args: &[String]) -> Self { Command { program: program.into(), args: args.to_vec() } } }
impl Planner for Command {
    fn name(&self) -> String { std::path::Path::new(&self.program).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default() }
    fn plan(&mut self, req: &PlanRequest, permit: &Permit, _: &mut dyn FnMut(&Step) -> bool) -> Res<(Vec<Step>, ModelUse)> {
        let at = Instant::now();
        let mut c = Run::new(&self.program);
        c.args(&self.args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).current_dir(std::env::temp_dir());
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
        let mut child = c.spawn().map_err(|e| Fault::Failed(format!("{} did not start: {e}", self.program)))?;
        let text = format!("{}\n\n{}", prompt::SYSTEM, prompt::state(req));
        if let Some(mut i) = child.stdin.take() { let _ = i.write_all(text.as_bytes()); }
        let mut out = child.stdout.take().ok_or(Fault::Failed("No answer.".into()))?;
        let reader = std::thread::spawn(move || { let mut s = Vec::new(); let _ = out.by_ref().take(100_000).read_to_end(&mut s); String::from_utf8_lossy(&s).to_string() });
        loop {
            if !permit.alive() || at.elapsed() > Duration::from_secs(120) { let _ = child.kill(); let _ = child.wait(); permit.pass()?; return Err(Fault::Failed("The model took too long.".into())) }
            match child.try_wait() { Ok(Some(s)) if s.success() => break, Ok(None) => std::thread::sleep(Duration::from_millis(10)), _ => return Err(Fault::Failed(format!("{} ended with an error.", self.name()))) }
        }
        let steps = prompt::parse(&reader.join().unwrap_or_default()).map_err(Fault::Unsupported)?;
        // how many tokens it took is not told
        Ok((steps, ModelUse { calls: 1, ms: at.elapsed().as_millis() as u32, ..Default::default() }))
    }
}
