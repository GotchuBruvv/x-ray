//! The common chat format over HTTP. The connection stays open between questions, and the answer comes in pieces, so that
//! a stop ends it at the server too.
use opendive_core::{gate::Permit, prompt, Fault, PlanRequest, Planner, Res};
use opendive_protocol::{clock::now_us, ModelUse, Step};
use serde_json::{json, Value};
use std::{io::{BufRead, BufReader}, sync::mpsc, time::Duration};

pub struct Http { agent: ureq::Agent, url: String, model: String, key: Option<String>, sees: bool, /** whether the server holds the model to the form of the answer */ form: bool, name: String }
fn host(url: &str) -> Option<(&str, &str)> { let (scheme, rest) = url.split_once("://")?; let h = rest.split('/').next()?; if h.contains('@') { return None } Some((scheme, if h.starts_with('[') { &h[..h.find(']')? + 1] } else { h.split(':').next()? })) }
/// How a server is held to the answer's form.
pub enum Form { Json(Value), Lines(String) }
impl Http {
    pub fn new(url: &str, model: &str, key: Option<String>, sees: bool, remote: bool) -> Res<Self> {
        let bad = |s: &str| Err(Fault::Denied(s.into()));
        let Some((scheme, h)) = host(url) else { return bad("This is not a web address.") };
        let here = matches!(h, "localhost" | "127.0.0.1" | "[::1]");
        if !here && !remote { return bad("This server is not on this computer. Names and texts on your screen would go there. Allow it first.") }
        if !here && scheme != "https" { return bad("A server elsewhere needs an https address.") }
        // no redirects: what is on the screen goes only where the person said
        let agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(4))).timeout_global(Some(Duration::from_secs(120))).max_redirects(0).proxy(None).http_status_as_error(false).build().new_agent();
        Ok(Http { agent, url: format!("{}/chat/completions", url.trim_end_matches('/')), model: model.into(), key, sees, form: true, name: format!("{model} at {h}") })
    }
    pub fn named(mut self, name: String) -> Self { self.name = name; self }
    fn body(&self, system: &str, text: &str, picture: Option<&[u8]>, max: u32, form: Option<&Form>) -> Value {
        let user = match picture { Some(p) => json!([{"type":"image_url","image_url":{"url":format!("data:image/bmp;base64,{}", base64(p))}},{"type":"text","text":text}]), None => json!(text) };
        let mut b = json!({"model":self.model,"messages":[{"role":"system","content":system},{"role":"user","content":user}],"temperature":0,"max_tokens":max,"stream":true,"stream_options":{"include_usage":true},"cache_prompt":true,"chat_template_kwargs":{"enable_thinking":false}});
        match form { Some(Form::Json(f)) => b["response_format"] = json!({"type":"json_schema","json_schema":{"name":"answer","strict":true,"schema":f}}), Some(Form::Lines(g)) => b["grammar"] = json!(g), None => {} }
        b
    }
    /// `piece` gets the answer so far each time it grows, and says false when it has enough.
    fn send(&self, body: Value, permit: &Permit, piece: &mut dyn FnMut(&str) -> bool) -> Res<(u16, String, ModelUse)> {
        let (agent, url, key, live) = (self.agent.clone(), self.url.clone(), self.key.clone(), permit.clone());
        enum News { Piece(String), End(Res<(u16, String, ModelUse)>) }
        let (tell, hear) = mpsc::channel();
        let start = now_us();
        // On a thread of its own: a server that hangs must not keep the stop waiting.
        std::thread::spawn(move || {
            let mut r = agent.post(&url).header("content-type", "application/json");
            if let Some(k) = key { r = r.header("authorization", format!("Bearer {k}")); }
            let end = match r.send(body.to_string()) {
                Err(e) => Err(Fault::Failed(format!("The model cannot be reached: {e}"))),
                Ok(mut r) => {
                    let status = r.status().as_u16();
                    let (mut text, mut usage) = (String::new(), ModelUse { calls: 1, ..Default::default() });
                    if status != 200 { text = r.body_mut().with_config().limit(4000).read_to_string().unwrap_or_default(); }
                    else { for line in BufReader::new(r.body_mut().as_reader()).lines() {
                        if !live.alive() || text.len() > 40_000 { break }
                        let Ok(line) = line else { break };
                        let Some(v) = line.strip_prefix("data:").and_then(|d| serde_json::from_str::<Value>(d.trim()).ok()) else { continue };
                        if let Some(t) = v["choices"][0]["delta"]["content"].as_str() { text += t; if tell.send(News::Piece(t.into())).is_err() { return } }
                        if let Some(u) = v.get("usage").filter(|u| u.is_object()) {
                            usage.prompt_tokens = u["prompt_tokens"].as_u64().unwrap_or(0) as u32; usage.output_tokens = u["completion_tokens"].as_u64().unwrap_or(0) as u32;
                            usage.cached_tokens = u["prompt_tokens_details"]["cached_tokens"].as_u64().map(|n| n as u32);
                        }
                        if usage.cached_tokens.is_none() { usage.cached_tokens = v["timings"]["cache_n"].as_u64().map(|n| n as u32) }
                    } }
                    usage.ms = ((now_us() - start) / 1000) as u32;
                    Ok((status, text, usage))
                }
            };
            let _ = tell.send(News::End(end));
        });
        let mut so_far = String::new();
        loop {
            permit.pass()?;
            match hear.recv_timeout(Duration::from_millis(10)) {
                Ok(News::End(r)) => return r,
                Ok(News::Piece(t)) => { so_far += &t; if !piece(&so_far) { return Ok((200, so_far, ModelUse { calls: 1, ms: ((now_us() - start) / 1000) as u32, ..Default::default() })) } }
                Err(mpsc::RecvTimeoutError::Timeout) => {} Err(_) => return Err(Fault::Failed("The model's answer broke off.".into())) }
        }
    }
    pub fn chat(&mut self, system: &str, text: &str, picture: Option<&[u8]>, max: u32, form: Form, permit: &Permit, piece: &mut dyn FnMut(&str) -> bool) -> Res<(String, ModelUse)> {
        let (mut status, mut answer, mut usage) = self.send(self.body(system, text, picture, max, self.form.then_some(&form)), permit, piece)?;
        if self.form && (status == 400 || status == 422) { self.form = false; (status, answer, usage) = self.send(self.body(system, text, picture, max, None), permit, piece)?; }
        match status {
            200 => Ok((answer, usage)),
            401 | 403 => Err(Fault::Denied("The model server refused the key.".into())),
            404 => Err(Fault::Failed(format!("The server does not know the model {}.", self.model))),
            429 => Err(Fault::Failed("The model server says: too many questions, or the limit is used up.".into())),
            n => Err(Fault::Failed(format!("The model server answered with error {n}."))),
        }
    }
}
/// A free question, used by the tests that compare ways of working.
pub fn ask(h: &mut Http, system: &str, text: &str, picture: Option<&[u8]>, form: Value, permit: &Permit) -> Res<(String, ModelUse)> { h.chat(system, text, picture, 200, Form::Json(form), permit, &mut |_| true) }
impl Planner for Http {
    fn name(&self) -> String { self.name.clone() }
    fn sees(&self) -> bool { self.sees }
    fn plan(&mut self, req: &PlanRequest, permit: &Permit, early: &mut dyn FnMut(&Step) -> bool) -> Res<(Vec<Step>, ModelUse)> {
        let mut read = 0;
        // Only while every line so far was a step: a model that talks around its answer is read as a whole afterwards.
        let mut plain = true;
        let (answer, usage) = self.chat(prompt::SYSTEM, &prompt::state(req), req.picture.as_deref(), 400, Form::Lines(prompt::grammar(req)), permit, &mut |text| {
            while let Some(i) = text[read..].find('\n').filter(|_| plain) {
                match prompt::line(&text[read..read + i]) { Ok(s) => { read += i + 1; if !early(&s) { return false } } Err(_) => plain = false }
            }
            true
        })?;
        Ok((prompt::parse(&answer).map_err(Fault::Unsupported)?, usage))
    }
}
fn base64(d: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = Vec::with_capacity(d.len().div_ceil(3) * 4);
    for c in d.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 { o.push(if i <= c.len() { A[(n >> (18 - 6 * i) & 63) as usize] } else { b'=' }) }
    }
    String::from_utf8(o).unwrap_or_default()
}
#[cfg(test)]
mod tests {
    use super::*;
    use opendive_core::{fake::{node, snap}, gate::{Gate, Why}};
    use opendive_protocol::{Role, Target};
    use std::{io::{Read, Write}, net::TcpListener, time::Instant};
    /// answers each request with the next text; None: never
    fn server(answers: Vec<Option<(u16, String)>>) -> (String, mpsc::Receiver<String>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", l.local_addr().unwrap());
        let (tell, asked) = mpsc::channel();
        std::thread::spawn(move || for a in answers {
            let (mut s, _) = l.accept().unwrap();
            let (mut b, mut n) = (vec![0; 200_000], 0);
            loop { let k = s.read(&mut b[n..]).unwrap(); n += k; let t = String::from_utf8_lossy(&b[..n]).to_string(); if let Some(i) = t.find("\r\n\r\n") { let len: usize = t.to_lowercase().split("content-length: ").nth(1).and_then(|x| x.split("\r\n").next()?.parse().ok()).unwrap_or(0); if n >= i + 4 + len { let _ = tell.send(t); break } } if k == 0 { break } }
            match a { None => std::thread::sleep(Duration::from_secs(3)), Some((status, body)) => { let _ = write!(s, "HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()); } }
        });
        (url, asked)
    }
    fn sse(t: &str) -> String { let (a, b) = t.split_at(t.len() / 2); format!("data: {}\n\ndata: {}\n\ndata: {}\n\ndata: [DONE]\n\n", json!({"choices":[{"delta":{"content":a}}]}), json!({"choices":[{"delta":{"content":b}}]}), json!({"choices":[],"usage":{"prompt_tokens":300,"completion_tokens":12,"prompt_tokens_details":{"cached_tokens":250}}})) }
    #[test]
    fn asks_and_reads_the_steps_and_does_without_a_form_when_it_must() {
        let good = "click 2\ndone";
        let (url, asked) = server(vec![Some((400, "{}".into())), Some((200, sse(good))), Some((200, sse("hm")))]);
        let mut h = Http::new(&url, "m", Some("k".into()), false, false).unwrap();
        let s = snap("app", vec![node(2, Role::Button, "Next")]);
        let req = PlanRequest { goal: "go on", snapshot: &s, history: &[], picture: None };
        let gate = Gate::default(); let p = gate.begin();
        let mut first = vec![];
        let (steps, u) = h.plan(&req, &p, &mut |s| { first.push(s.clone()); true }).unwrap();
        assert_eq!(first, steps[..1], "the first step is there before the answer ends");
        assert_eq!((steps[0].target.clone(), u.prompt_tokens, u.cached_tokens, u.output_tokens), (Some(Target::Id(2)), 300, Some(250), 12));
        assert!(asked.recv().unwrap().contains("\"grammar\"") && !asked.recv().unwrap().contains("\"grammar\""));
        assert!(matches!(h.plan(&req, &p, &mut |_| true), Err(Fault::Unsupported(_))));
    }
    #[test]
    fn a_stop_does_not_wait_for_the_model() {
        let (url, asked) = server(vec![None]);
        let mut h = Http::new(&url, "m", None, false, false).unwrap();
        let gate = Gate::default(); let p = gate.begin(); let g = gate.clone();
        std::thread::spawn(move || { asked.recv().unwrap(); g.stop(Why::Person); });
        let s = snap("app", vec![]); let at = Instant::now();
        assert_eq!(h.plan(&PlanRequest { goal: "x", snapshot: &s, history: &[], picture: None }, &p, &mut |_| true).unwrap_err(), Fault::Cancelled);
        assert!(at.elapsed() < Duration::from_millis(1500));
    }
    #[test]
    fn nothing_leaves_the_computer_unasked() {
        for u in ["https://example.com/v1", "http://192.168.1.5/v1", "http://localhost.evil.com/v1", "http://127.0.0.1@evil.com/v1", "nonsense"] { assert!(Http::new(u, "m", None, false, false).is_err(), "{u}"); }
        assert!(Http::new("http://example.com/v1", "m", None, false, true).is_err());
        assert!(Http::new("https://example.com/v1", "m", None, false, true).is_ok());
        assert!(Http::new("http://localhost:11434/v1", "m", None, false, false).is_ok());
    }
    #[test]
    fn encodes() { for (a, b) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foob", "Zm9vYg==")] { assert_eq!(base64(a.as_bytes()), b) } }
}
