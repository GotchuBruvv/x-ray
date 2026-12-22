//! Any program that reads a question and prints an answer: that is how subscriptions of AI apps are used. Starting one takes
//! longer than its answer, so one that can wait for its question is started ahead of time.
use opendive_core::{gate::Permit, prompt, Fault, PlanRequest, Planner, Res};
use opendive_protocol::{ModelUse, Step};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, io::{BufRead, BufReader, Read, Write}, process::{Child, ChildStdin, Command as Run, Stdio}, sync::{mpsc, OnceLock}, time::{Duration, Instant}};

/// How the program takes its question.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Talk {
    /// on its input, which is closed afterwards
    #[default]
    Input,
    /// in place of the argument `{question}`
    Argument,
    /// Claude Code's stream of JSON lines. It waits for the question, so it can be started ahead.
    Stream,
}
/// Lets the program around this one see to it that nothing is left running.
pub static ADOPT: OnceLock<fn(&Child)> = OnceLock::new();
const LONGEST: Duration = Duration::from_secs(120);

pub struct Command { name: String, program: String, args: Vec<String>, env: BTreeMap<String, String>, talk: Talk, spare: Option<Started> }
struct Started { child: Child, input: Option<ChildStdin>, answer: mpsc::Receiver<String> }
impl Drop for Started { fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); } }

/// The last message of a stream: {"type":"result","result":"..."}.
fn result(line: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    (v["type"] == "result").then(|| v["result"].as_str().unwrap_or_default().to_string())
}
impl Command {
    pub fn new(name: Option<&str>, program: &str, args: &[String], env: &BTreeMap<String, String>, talk: Talk) -> Self {
        let own = || std::path::Path::new(program).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        Command { name: name.map(Into::into).unwrap_or_else(own), program: program.into(), args: args.to_vec(), env: env.clone(), talk, spare: None }
    }
    fn start(&self, question: &str) -> Res<Started> {
        let mut c = Run::new(&self.program);
        c.args(self.args.iter().map(|a| if self.talk == Talk::Argument && a == "{question}" { question } else if a == "{system}" { prompt::SYSTEM } else { a.as_str() }));
        c.envs(&self.env).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).current_dir(std::env::temp_dir());
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
        let mut child = c.spawn().map_err(|e| Fault::Failed(format!("{} did not start: {e}", self.name)))?;
        if let Some(adopt) = ADOPT.get() { adopt(&child) }
        let input = child.stdin.take();
        let out = child.stdout.take().ok_or(Fault::Failed("No answer.".into()))?;
        let (tell, answer) = mpsc::channel();
        let stream = self.talk == Talk::Stream;
        std::thread::spawn(move || {
            let mut out = out.take(2_000_000);
            let text = if stream { BufReader::new(out).lines().map_while(Result::ok).find_map(|l| result(&l)).unwrap_or_default() } else { let mut b = Vec::new(); let _ = out.read_to_end(&mut b); String::from_utf8_lossy(&b).to_string() };
            let _ = tell.send(text);
        });
        Ok(Started { child, input, answer })
    }
}
impl Planner for Command {
    fn name(&self) -> String { self.name.clone() }
    fn wake(&mut self) { if self.talk == Talk::Stream && self.spare.is_none() { self.spare = self.start("").ok() } }
    fn rest(&mut self) { self.spare = None }
    fn plan(&mut self, req: &PlanRequest, permit: &Permit, _: &mut dyn FnMut(&Step) -> bool) -> Res<(Vec<Step>, ModelUse)> {
        let at = Instant::now();
        // Where an app takes instructions apart from the question, they replace its own, which are long and about other work.
        let text = if self.args.iter().any(|a| a == "{system}") { prompt::state(req) } else { format!("{}\n\n{}", prompt::SYSTEM, prompt::state(req)) };
        // A fresh one for each question: what was on the screen before must not weigh on it.
        let ready = self.spare.take().and_then(|mut s| matches!(s.child.try_wait(), Ok(None)).then_some(s));
        let mut run = match ready { Some(s) => s, None => self.start(&text)? };
        if let Some(mut i) = run.input.take() {
            let (talk, text) = (self.talk, if self.talk == Talk::Stream { serde_json::json!({"type":"user","message":{"role":"user","content":text}}).to_string() + "\n" } else { text });
            // on a thread of its own: a program that does not read must not hold up the stop
            if talk != Talk::Argument { std::thread::spawn(move || { let _ = i.write_all(text.as_bytes()); let _ = i.flush(); }); }
        }
        self.wake(); // the next question may follow at once
        let answer = loop {
            permit.pass()?;
            match run.answer.recv_timeout(Duration::from_millis(10)) {
                Ok(a) => break a,
                Err(mpsc::RecvTimeoutError::Timeout) if at.elapsed() < LONGEST => {}
                _ => return Err(Fault::Failed(format!("{} did not answer in time.", self.name))),
            }
        };
        if answer.trim().is_empty() { return Err(Fault::Failed(format!("{} gave no answer. Check that it is signed in and has some of its limit left.", self.name))) }
        // how many tokens it took is not told
        Ok((prompt::parse(&answer).map_err(Fault::Unsupported)?, ModelUse { calls: 1, ms: at.elapsed().as_millis() as u32, ..Default::default() }))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use opendive_core::{fake::{node, snap}, gate::{Gate, Why}};
    use opendive_protocol::Role;
    /// PowerShell stands for an AI app here.
    fn app(script: &str, talk: Talk) -> Command { Command::new(Some("Test"), "powershell.exe", &["-NoProfile".into(), "-Command".into(), script.into(), "{question}".into()][..if talk == Talk::Argument { 4 } else { 3 }], &BTreeMap::from([("DIVE_TEST".into(), "click 2".into())]), talk) }
    fn ask(c: &mut Command) -> Res<Vec<Step>> { let s = snap("app", vec![node(2, Role::Button, "Next")]); c.plan(&PlanRequest { goal: "go on", snapshot: &s, history: &[], picture: None }, &Gate::default().begin(), &mut |_| true).map(|r| r.0) }
    #[test]
    fn takes_answers_from_input_and_stream() {
        let steps = ask(&mut app("$q = [Console]::In.ReadToEnd(); if ($q.Contains('Next')) { $env:DIVE_TEST; 'done' }", Talk::Input)).unwrap();
        assert_eq!(steps.len(), 2);
        let mut c = app("$l = [Console]::In.ReadLine(); if ($l.Contains('Next')) { '{\"type\":\"system\"}'; '{\"type\":\"result\",\"result\":\"click 2\\ndone\"}' }; Start-Sleep 30", Talk::Stream);
        c.wake();
        assert_eq!(ask(&mut c).unwrap(), steps);
        assert!(c.spare.is_some());
        c.rest();
        assert!(c.spare.is_none());
    }
    #[test]
    fn a_silent_app_says_so_and_a_stop_ends_it() {
        assert!(matches!(ask(&mut app("exit 1", Talk::Input)), Err(Fault::Failed(m)) if m.contains("signed in")));
        let gate = Gate::default(); let p = gate.begin(); let g = gate.clone();
        std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(100)); g.stop(Why::Person); });
        let (s, at) = (snap("app", vec![]), Instant::now());
        assert_eq!(app("Start-Sleep 30", Talk::Input).plan(&PlanRequest { goal: "x", snapshot: &s, history: &[], picture: None }, &p, &mut |_| true).unwrap_err(), Fault::Cancelled);
        assert!(at.elapsed() < Duration::from_secs(4));
    }
}
