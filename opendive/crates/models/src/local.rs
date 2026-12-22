//! A model file on this computer. llama.cpp runs as a program of its own, only reachable from here and only with a key
//! that is made for this run. It stays warm between tasks and ends with OpenDive.
use crate::http::Http;
use opendive_core::{gate::Permit, Fault, PlanRequest, Planner, Res};
use opendive_protocol::{ModelUse, Step};
use std::{hash::{BuildHasher, Hasher}, io::{Read, Write}, net::{TcpListener, TcpStream}, path::Path, process::{Child, Command, Stdio}, time::{Duration, Instant}};

pub struct Local { child: Child, pub http: Http, pub load_ms: u64 }
fn random() -> String { (0..4).map(|_| format!("{:016x}", std::hash::RandomState::new().build_hasher().finish())).collect() }
impl Local {
    pub fn start(server: &str, model: &str, projector: Option<&str>, layers: Option<u32>) -> Res<Self> {
        for f in [Some(server), Some(model), projector].into_iter().flatten() { if !Path::new(f).is_file() { return Err(Fault::Failed(format!("The file {f} is missing."))) } }
        let at = Instant::now();
        let port = TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(|e| Fault::Failed(e.to_string()))?.port();
        let key = random();
        let mut c = Command::new(server);
        c.args(["--model", model, "--host", "127.0.0.1", "--port", &port.to_string(), "--ctx-size", "4096", "--parallel", "1", "--n-gpu-layers", &layers.unwrap_or(99).to_string(), "--flash-attn", "auto", "--jinja", "--no-webui"]);
        if let Some(p) = projector { c.args(["--mmproj", p]); }
        c.env("LLAMA_API_KEY", &key).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).current_dir(Path::new(server).parent().unwrap_or(Path::new(".")));
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
        let child = c.spawn().map_err(|e| Fault::Failed(format!("llama.cpp did not start: {e}")))?;
        let name = Path::new(model).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let http = Http::new(&format!("http://127.0.0.1:{port}/v1"), "local", Some(key), projector.is_some(), false)?.named(name);
        let mut l = Local { child, http, load_ms: 0 };
        while !healthy(port) {
            if let Ok(Some(_)) = l.child.try_wait() { return Err(Fault::Failed("The model did not load. There may be too little memory free: choose a smaller one or close other programs.".into())) }
            if at.elapsed() > Duration::from_secs(90) { return Err(Fault::Failed("The model took too long to load.".into())) }
            std::thread::sleep(Duration::from_millis(60));
        }
        l.load_ms = at.elapsed().as_millis() as u64;
        Ok(l)
    }
    pub fn process(&self) -> &Child { &self.child }
}
fn healthy(port: u16) -> bool {
    let Ok(mut s) = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300)) else { return false };
    let _ = s.set_read_timeout(Some(Duration::from_millis(1000)));
    let mut b = [0; 32];
    s.write_all(b"GET /health HTTP/1.1\r\nhost: localhost\r\nconnection: close\r\n\r\n").is_ok() && s.read(&mut b).is_ok_and(|n| String::from_utf8_lossy(&b[..n]).contains(" 200 "))
}
impl Drop for Local { fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); } }
impl Planner for Local {
    fn name(&self) -> String { self.http.name() }
    fn sees(&self) -> bool { self.http.sees() }
    fn plan(&mut self, req: &PlanRequest, permit: &Permit, early: &mut dyn FnMut(&Step) -> bool) -> Res<(Vec<Step>, ModelUse)> { self.http.plan(req, permit, early) }
}
