//! Line-delimited JSON-RPC. Only the transport writes to stdout.
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use image::{ImageFormat, ImageReader};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use thiserror::Error;
use tokio::io::{self, AsyncBufRead, AsyncBufReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::broadcast;
use tokio::time::Instant;

use crate::{
    control::{
        self, Action, ControlError, ControlHandle, ControlStatus, Envelope, HoldSpec, SessionEvent,
        SessionState, StepRef, Update,
    },
    daemon::{DaemonIpc, GrantOwner},
    desktop::{CaptureRequest, CoordinateSpace, DesktopError, ObservationRef, Rect},
    host::{
        ActRequest, AnnotationRequest, Assessment, ClientId, ExternalAction, ExternalReply,
        ExternalRequest, Host, HostCapabilities, HostError, HostObservation, HostOperations,
        IpcHost, LocalHost, ObserveResult, ObserveToken, PostAction, Rejection, RequestId,
        RequestState, ReviewId, SubmissionOutcome, SubmitOptions, SubmitReply,
    },
    overlay::OverlayShape,
    ui_copy::ERR_MCP_BLOCKED,
};

#[derive(Debug, Error)]
pub enum McpError {
    #[error("MCP is unavailable")]
    Unavailable,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Control(#[from] ControlError),
    #[error(transparent)]
    Host(#[from] HostError),
}

/// All desktop requests go through the owner. Stdout is reserved for JSON-RPC.
pub async fn serve_stdio(host: &LocalHost) -> Result<(), McpError> {
    serve_standalone(host, BufReader::new(io::stdin()), io::stdout()).await
}

pub async fn serve_stdio_over_ipc(host: &IpcHost) -> Result<(), McpError> {
    serve_loop(host, BufReader::new(io::stdin()), io::stdout(), None).await
}

enum Packet {
    Request(Value),
    Response(Value),
}

impl Packet {
    fn hold(&self) -> bool {
        self.calls("desktop_act")
            && matches!(self, Self::Request(r) if r["params"]["arguments"]["action"].get("hold").is_some())
    }

    fn priority(&self) -> bool {
        let Self::Request(r) = self else { return false };
        let args = &r["params"]["arguments"];
        self.calls("session_status") && args.get("get_result").is_some()
            || self.calls("desktop_act")
                && (args["action"].get("release").is_some()
                    || args["action"].get("release_all").is_some())
    }

    fn calls(&self, tool: &str) -> bool {
        matches!(self, Packet::Request(value)
            if value["method"] == "tools/call" && value["params"]["name"] == tool)
    }
}

/// Run the stdio protocol on any pair of asynchronous streams.
pub async fn serve_rw(
    control: ControlHandle,
    reader: impl AsyncBufRead + Unpin,
    writer: impl AsyncWrite + Unpin,
) -> Result<(), McpError> {
    serve_loop(&LocalHost::new(control), reader, writer, None).await
}

/// Run the standalone stdio protocol on any pair of asynchronous streams,
/// flushing pending replies and exiting once the session terminates.
pub async fn serve_rw_standalone(
    control: ControlHandle,
    reader: impl AsyncBufRead + Unpin,
    writer: impl AsyncWrite + Unpin,
) -> Result<(), McpError> {
    serve_standalone(&LocalHost::new(control), reader, writer).await
}

pub use serve_rw as serve_rw_attached;

pub async fn serve_rw_over_ipc(
    ipc: Arc<dyn DaemonIpc>,
    reader: impl AsyncBufRead + Unpin,
    writer: impl AsyncWrite + Unpin,
) -> Result<(), McpError> {
    serve_loop(&IpcHost::new(ipc), reader, writer, None).await
}

struct StopWatcher<'a> {
    control: &'a ControlHandle,
    events: broadcast::Receiver<SessionEvent>,
    terminated: bool,
    check_status: bool,
}

impl<'a> StopWatcher<'a> {
    async fn new(control: &'a ControlHandle) -> Result<Self, McpError> {
        let events = control.events().await?;
        let terminated = control.status().await?.state == SessionState::Terminated;
        Ok(Self {
            control,
            events,
            terminated,
            check_status: false,
        })
    }

    async fn wait(&mut self) {
        if self.terminated {
            return;
        }
        loop {
            if self.check_status {
                match self.control.status().await {
                    Ok(status) if status.state != SessionState::Terminated => {
                        self.check_status = false;
                    }
                    Ok(_) | Err(_) => {
                        self.terminated = true;
                        return;
                    }
                }
            }
            match self.events.recv().await {
                Ok(SessionEvent::State(SessionState::Terminated))
                | Err(broadcast::error::RecvError::Closed) => {
                    self.terminated = true;
                    return;
                }
                Ok(_) => {}
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    self.check_status = true;
                }
            }
        }
    }
}

async fn serve_standalone(
    host: &LocalHost,
    reader: impl AsyncBufRead + Unpin,
    writer: impl AsyncWrite + Unpin,
) -> Result<(), McpError> {
    let stop = StopWatcher::new(host.control()).await?;
    serve_loop(host, reader, writer, Some(stop)).await
}

async fn serve_loop(
    host: &dyn Host,
    reader: impl AsyncBufRead + Unpin,
    writer: impl AsyncWrite + Unpin,
    stop: Option<StopWatcher<'_>>,
) -> Result<(), McpError> {
    let dispatcher = Dispatcher::new(host);
    let result = serve_client(&dispatcher, reader, writer, stop).await;
    dispatcher.retire().await;
    result
}

async fn serve_client(
    dispatcher: &Dispatcher<'_>,
    mut reader: impl AsyncBufRead + Unpin,
    mut writer: impl AsyncWrite + Unpin,
    mut stop: Option<StopWatcher<'_>>,
) -> Result<(), McpError> {
    let mut line = Vec::new();
    let mut queued = VecDeque::<Packet>::new();
    let mut eof = false;
    loop {
        let terminated = stop.as_ref().is_some_and(|watch| watch.terminated);
        let packet = match queued.pop_front() {
            Some(packet) => packet,
            None if eof || terminated => break,
            None => {
                tokio::select! {
                    biased;
                    _ = async { stop.as_mut().unwrap().wait().await }, if stop.is_some() => break,
                    read = reader.read_until(b'\n', &mut line) => {
                        if read? == 0 {
                            break;
                        }
                        decode(&mut line)
                    }
                }
            }
        };
        // Keep ordinary requests and responses ordered. A stop must still reach
        // the owner while a slow action or capture is waiting on the same pipe.
        let hold = packet.hold();
        let active = dispatcher.packet(packet);
        tokio::pin!(active);
        let response = loop {
            let watching = stop.as_ref().is_some_and(|watch| !watch.terminated);
            let stopped = stop.as_ref().is_some_and(|watch| watch.terminated);
            tokio::select! {
                biased;
                response = &mut active => break response,
                // A pipelined lookup may already be buffered behind the Hold.
                _ = std::future::ready(()), if hold && queued.iter().any(Packet::priority) => {
                    let index = queued.iter().position(Packet::priority).unwrap();
                    if let Some(reply) = dispatcher.packet(queued.remove(index).unwrap()).await {
                        write_response(&mut writer, reply).await?;
                    }
                }
                _ = async { stop.as_mut().unwrap().wait().await }, if watching => {}
                read = reader.read_until(b'\n', &mut line), if !eof && !stopped && queued.len() < 32 => {
                    if read? == 0 { eof = true; continue; }
                    let mut next = decode(&mut line);
                    if next.calls("session_stop") {
                        let status = dispatcher.host.status().await?;
                        if !matches!(status.state, SessionState::Paused | SessionState::Terminated | SessionState::Editing) {
                            let Some(reply) = dispatcher.packet(next).await else { continue; };
                            next = Packet::Response(reply);
                        }
                    }
                    queued.push_back(next);
                }
            }
        };
        if let Some(response) = response {
            write_response(&mut writer, response).await?;
        }
    }
    Ok(())
}

async fn write_response(
    writer: &mut (impl AsyncWrite + Unpin),
    response: Value,
) -> Result<(), McpError> {
    let mut encoded = serde_json::to_vec(&response)?;
    encoded.push(b'\n');
    writer.write_all(&encoded).await?;
    writer.flush().await?;
    Ok(())
}

fn decode(line: &mut Vec<u8>) -> Packet {
    let request = match serde_json::from_slice(line) {
        Ok(value) => Packet::Request(value),
        Err(_) => {
            Packet::Response(json!({"jsonrpc":"2.0","id":null,"error":error(-32700,"Parse error")}))
        }
    };
    line.clear();
    request
}

fn error(code: i32, message: impl Into<String>) -> Value {
    json!({"code": code, "message": message.into()})
}

/// One client, independent of JSON-RPC framing. Only the Owner can issue its
/// registration. Priority calls never borrow a pending action's view state.
pub struct Dispatcher<'a> {
    host: &'a dyn Host,
    session: Mutex<Option<Arc<ClientSession<'a>>>>,
}

// Keep in-flight replies attached to their original Session, even if another
// call observes a reset while an image is being encoded.
struct ClientSession<'a> {
    id: String,
    host: &'a dyn Host,
    registration: tokio::sync::OnceCell<Option<HostCapabilities>>,
    read_caps: Mutex<Option<(ClientId, HostOperations)>>,
    last_activity: Mutex<Instant>,
    views: Mutex<ClientViews>,
}

impl<'a> Dispatcher<'a> {
    pub fn new(host: &'a dyn Host) -> Self {
        Self {
            host,
            session: Mutex::default(),
        }
    }

    async fn read(
        &self,
        renew_idle: bool,
    ) -> Result<(ControlStatus, Arc<ClientSession<'a>>), Value> {
        let status = self.host.status().await.map_err(host_error)?;
        let mut session = self.session.lock().unwrap();
        // Only a fresh read may replace an idle registration and its views.
        // Mutations and result lookups stay attached to the original scope.
        if session.as_ref().is_none_or(|s| {
            s.id != status.session_id
                || (renew_idle
                    && matches!(s.registration.get(), Some(Some(_)))
                    && s.last_activity.lock().unwrap().elapsed() >= control::REGISTRATION_TIMEOUT)
        }) {
            *session = Some(Arc::new(ClientSession {
                id: status.session_id.clone(),
                host: self.host,
                registration: Default::default(),
                read_caps: Default::default(),
                last_activity: Mutex::new(Instant::now()),
                views: Default::default(),
            }));
        }
        Ok((status, session.as_ref().unwrap().clone()))
    }

    // A priority Release must not wait on another status round trip. Never
    // re-register and retry a mutation when its original client has expired.
    async fn current(&self) -> Result<Arc<ClientSession<'a>>, Value> {
        let client = self.session.lock().unwrap().clone();
        match client {
            Some(client) => Ok(client),
            None => Ok(self.read(false).await?.1),
        }
    }
}

impl ClientSession<'_> {
    async fn capabilities(&self) -> Result<Option<&HostCapabilities>, HostError> {
        let caps = self
            .registration
            .get_or_try_init(|| async {
                let Some(host) = self.host.external() else {
                    return Ok(None);
                };
                let sent = Instant::now();
                match host.request(ExternalRequest::RegisterClient).await {
                    Ok(ExternalReply::Registered(caps)) => {
                        *self.last_activity.lock().unwrap() = sent;
                        Ok(Some(caps))
                    }
                    Err(HostError::ProtocolMismatch(reason))
                        if reason == crate::host::ipc::EXTERNAL_UNSUPPORTED =>
                    {
                        Ok(None)
                    }
                    Err(err) => Err(err),
                    _ => Err(HostError::ProtocolMismatch("Expected registration".into())),
                }
            })
            .await?;
        Ok(caps.as_ref())
    }

    async fn read_capabilities(&self) -> Result<Option<(ClientId, HostOperations)>, HostError> {
        if let Some(caps) = *self.read_caps.lock().unwrap() {
            return Ok(Some(caps));
        }
        let caps = self
            .status_capabilities()
            .await?
            .map(|c| (c.client_scope, c.operations));
        *self.read_caps.lock().unwrap() = caps;
        Ok(caps)
    }

    async fn status_capabilities(&self) -> Result<Option<HostCapabilities>, HostError> {
        let Some(Some(original)) = self.registration.get() else {
            return Ok(self.capabilities().await?.cloned());
        };
        // IPC v2 negotiates capabilities on registration only. Probe current
        // policy without retiring the client that owns the Turn and results.
        let host = self.host.external().unwrap();
        let ExternalReply::Registered(mut current) =
            host.request(ExternalRequest::RegisterClient).await?
        else {
            return Err(HostError::ProtocolMismatch("Expected registration".into()));
        };
        if current.client_scope != original.client_scope {
            host.request(ExternalRequest::RetireClient {
                client: current.client_scope,
            })
            .await?;
            current.client_scope = original.client_scope;
        }
        Ok(Some(current))
    }
}

impl Dispatcher<'_> {
    pub async fn retire(self) {
        if let Some(session) = self.session.into_inner().unwrap()
            && let Some(Some(caps)) = session.registration.get()
            && let Some(host) = self.host.external()
        {
            let _ = host
                .request(ExternalRequest::RetireClient {
                    client: caps.client_scope,
                })
                .await;
        }
    }

    async fn packet(&self, packet: Packet) -> Option<Value> {
        match packet {
            Packet::Request(request) => self.dispatch(request).await,
            Packet::Response(response) => Some(response),
        }
    }

    pub async fn dispatch(&self, request: Value) -> Option<Value> {
        let _req = crate::logging::next_req();
        let id = request.get("id");
        let method = request.get("method").and_then(Value::as_str);
        if request["jsonrpc"] != "2.0"
            || method.is_none()
            || id.is_some_and(|id| !id.is_string() && !id.is_i64() && !id.is_u64())
        {
            return Some(
                json!({"jsonrpc":"2.0","id":null,"error":error(-32600,"Invalid Request")}),
            );
        }
        // Notifications carry no id. In particular, never run a fire-and-forget mutation.
        let id = id?;
        let params = request.get("params").cloned().unwrap_or_else(|| json!({}));
        let response = match self.method(method?, params).await {
            Ok(result) => json!({"jsonrpc":"2.0", "id":id, "result":result}),
            Err(error) => json!({"jsonrpc":"2.0", "id":id, "error":error}),
        };
        Some(response)
    }

    async fn method(&self, method: &str, params: Value) -> Result<Value, Value> {
        if !params.is_object() {
            return Err(error(-32602, "Invalid params"));
        }
        match method {
            "initialize" => {
                let version = params["protocolVersion"]
                    .as_str()
                    .filter(|v| matches!(*v, "2024-11-05" | "2025-03-26" | "2025-06-18"))
                    .unwrap_or("2025-11-25");
                Ok(json!({
                    "protocolVersion":version,
                    "capabilities":{"tools":{"listChanged":false}},
                    "serverInfo":{"name":"deskdive","version":env!("CARGO_PKG_VERSION")}
                }))
            }
            "ping" => Ok(json!({})),
            "tools/call" => self.call(params).await,
            "tools/list" => Ok(json!({"tools":tools()})),
            _ => Err(error(-32601, "Method not found")),
        }
    }
}

fn tools() -> Value {
    let number = json!({"type":"integer","minimum":0});
    let text = json!({"type":"string"});
    let id = json!({"type":"string","pattern":"^[0-9]+$"});
    let source = json!({"type":"object","required":["surface_id","observation_id"],
        "properties":{"surface_id":id,"observation_id":id}});
    let coordinates = json!({"type":["string","object"],"properties":{"view_normalized":id},
        "description":"source_normalized or {view_normalized: view_id}."});
    let step = json!({"type":"object","required":["step"],"properties":{"step":{"type":"object",
        "description":"Step from session_status get_result."}}});
    let empty = json!({"type":"object","properties":{},"additionalProperties":false});
    let point = json!({
        "type":"object","required":["x","y"],
        "properties":{"x":{"type":"number","minimum":0,"maximum":1},"y":{"type":"number","minimum":0,"maximum":1}}
    });
    let target = json!({"type":"object","minProperties":1,"maxProperties":1,"additionalProperties":false,
        "properties":{"point":point,"query":text,"node":{"type":"integer","minimum":0}}});
    let positive = json!({"type":"integer","minimum":1});
    let rect = json!({"type":"object","required":["x","y","width","height"],
        "properties":{"x":{"type":"integer"},"y":{"type":"integer"},"width":positive,"height":positive}});
    let envelope = json!({
        "type":"object","required":["session_id","generation_id","seq","command_id","scene_revision"],
        "properties":{"session_id":text,"generation_id":number,"seq":number,"command_id":text,
            "observation_id":{"type":["integer","null"]},"scene_revision":number}
    });
    let circle = json!({"type":"object","required":["center","radius_px"],"properties":{"center":point,"radius_px":{"type":"number","exclusiveMinimum":0}}});
    let box_shape = json!({"type":"object","required":["bounds"],"properties":{"bounds":rect}});
    let arrow =
        json!({"type":"object","required":["from","to"],"properties":{"from":point,"to":point}});
    let label =
        json!({"type":"object","required":["at","text"],"properties":{"at":point,"text":text}});
    let shape = json!({"type":"object","minProperties":1,"maxProperties":1,"additionalProperties":false,"properties":{
        "circle":circle,
        "box":box_shape,
        "normalized_rect":{"type":"object","required":["top_left","bottom_right"],"properties":{"top_left":point,"bottom_right":point},"additionalProperties":false},
        "arrow":arrow,
        "label":label
    }});
    let action = json!({
        "type":"object",
        "description":"Exactly one action key (for stopping or clearing overlays, use session_stop or overlay_annotate with shapes: []).",
        "minProperties":1,
        "maxProperties":1,
        "additionalProperties":false,
        "properties":{
            "text":{"type":"string","description":"Type literal text via Unicode injection; this is not a physical key press, so pages may see an empty KeyboardEvent.code. For a real key press (games, shortcut handlers), use key with a single-character chord instead."},
            "key":{"type":"object","description":"Press a real key chord, e.g. {\"chord\":[\"Down\"]} or {\"chord\":[\"s\"]} for a single printable character as a virtual-key press.","required":["chord"],"properties":{"chord":{"type":"array","items":text,"minItems":1}}},
            "click":{"type":"object","required":["target","button","count"],"properties":{"target":target,"button":{"type":"string","enum":["left","right","middle"]},"count":{"type":"integer","minimum":1,"maximum":255}}},
            "move":{"type":"object","required":["target"],"properties":{"target":target}},
            "drag":{"type":"object","required":["from","to"],"properties":{"from":target,"to":target}},
            "scroll":{"type":"object","required":["target","delta"],"properties":{"target":target,"delta":{"type":"integer"}}},
            "inspect":{"type":"object","properties":{"target":target}},
            "wait":{"type":"object","required":["secs","nanos"],"properties":{"secs":number,"nanos":number}},
            "begin_turn":empty,
            "finish":{"type":"object","required":["turn_id"],"properties":{"turn_id":id}},
            "hold":{"type":"object","required":["inputs","duration_ms"],"properties":{
                "duration_ms":positive,"inputs":{"type":"object","properties":{
                    "keys":{"type":"object","required":["keys"],"properties":{"keys":{"type":"array","items":text,"minItems":1,"maxItems":2},"modifier":text}},
                    "button":{"type":"object","required":["button","anchor"],"properties":{"button":text,"anchor":point}}
                }}}},
            "release":step,
            "release_all":step,
            "circle":circle,
            "box":box_shape,
            "arrow":arrow,
            "label":label
        }
    });
    let update = json!({"type":"object","minProperties":1,"maxProperties":1,"additionalProperties":false,
        "properties":{"ready":action,"semantic_action":{"type":"object","required":["intent","target","expected_effect"],
            "properties":{"intent":{"type":"string","description":"Use open_url, launch_app, focus_window or clipboard_paste for native operations."},"target":text,"expected_effect":text}}}});
    json!([
        {"name":"desktop_observe","description":"Capture a HUD-free JPEG. Optional roi crops virtual desktop pixels before max_size scaling. Keep using full source bounds for normalized desktop_act points.","inputSchema":{
            "type":"object","additionalProperties":false,"properties":{
                "monitor_id":{"type":"string","minLength":1},
                "include_image":{"type":"boolean","default":true},
                "source":source,
                "max_size":{"type":"array","items":positive,"minItems":2,"maxItems":2},
                "roi":rect,
                "since_observation_id":{"type":"integer","minimum":0,"description":"Pass the latest observation ID from this connection to omit unchanged images."}
            }}},
        {"name":"desktop_act","description":"Submit one action or update with the observed envelope. Guide blocks desktop input. DryRun returns a plan. StepConfirm and destructive actions require local confirmation.","inputSchema":{
            "type":"object","properties":{
                "seen":{"type":"integer","minimum":0,"description":"Number of the picture that came with the request, for the first action on it. Not together with request_id."},
                "envelope":envelope,"action":action,"update":update,"coordinates":coordinates,
                "request_id":{"type":"string","pattern":"^[0-9]+$","description":"Increasing ID for correlated actions, required for turn and hold controls."},
                "post_action":{"type":"string","enum":["automatic","client_managed"],"default":"automatic","description":"For point moves, clicks and scrolls, client_managed skips optional verification. Local review and progress checks still apply."},
                "look":{"type":"boolean","default":true,"description":"false: do not answer with the screen, because another step follows at once."},
                "path":{"type":"array","items":{"type":"array","items":{"type":"number"},"minItems":2,"maxItems":2},"minItems":2,"maxItems":200,"description":"Instead of an action: draw one line with the left button held through these places, x and y from 0 to 1."},
                "chase":{"type":"object","description":"Instead of an action: click a thing of one colour that moves, again and again for up to 5000 ms. x and y from 0 to 1 on the JPEG in picture (base64), bounds of that monitor, window in front on it."},
                "when":{"type":"object","description":"Instead of an action: look at 1 to 4 places, many times a second for ms (up to 5000), and click as soon as one of them has about its color [r,g,b], or without one is not as it was. x, y and click from 0 to 1 of bounds, only while window is in front, at most left clicks. first: the first of several calls. The answer has the places for the next call."},
                "unasked":{"type":"string","description":"The id of a window: make this click only while it is in front, and not when the person would have to confirm it or it is on a password field."},
                "careful":{"type":"boolean","default":false,"description":"true: the person has to press Confirm for this step."},
                "return_observation":{"type":"boolean","default":false,"description":"Return a fresh JPEG after applying a point move, click or scroll. A missing image does not undo the action."}
            },"additionalProperties":false}},
        {"name":"overlay_annotate","description":"Append shapes on the captured desktop, including in Guide. An empty list clears the canvas. Unavailable during review.","inputSchema":{
            "type":"object","properties":{"envelope":envelope,"base_revision":number,"request_id":id,"shapes":{"type":"array","items":shape}},"required":["shapes"],"additionalProperties":false}},
        {"name":"session_status","description":"Read session state, look up a result, or take a HUD command addressed to this client.","inputSchema":{
            "type":"object","properties":{
                "get_result":id,
                "take_command":{"type":"boolean","const":true,"description":"Consume one command. Supply request_id and omit get_result."},
                "request_id":{"type":"string","pattern":"^[0-9]+$","description":"Increasing request ID for take_command, shared with correlated actions."}
            },"additionalProperties":false}},
        {"name":"session_resume","description":"Check whether local control has resumed. This read-only check cannot clear a pause, stop, edit or pending review.","inputSchema":empty},
        {"name":"session_stop","description":"Stop automation, release held input and flush audio.","inputSchema":empty}
    ])
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Act {
    envelope: Option<Envelope>,
    action: Option<McpAction>,
    update: Option<Update>,
    request_id: Option<RequestId>,
    #[serde(default)]
    coordinates: CoordinateSpace,
    #[serde(default)]
    stroke: Vec<crate::desktop::NormPoint>,
    #[serde(default)]
    post_action: PostAction,
    #[serde(default)]
    return_observation: bool,
    #[serde(default)]
    careful: bool,
    #[serde(default)]
    unasked: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum McpAction {
    Legacy(Action),
    Scoped(ScopedAction),
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
enum ScopedAction {
    BeginTurn {},
    Finish {
        #[serde(with = "crate::decimal")]
        turn_id: u64,
    },
    Hold(HoldSpec),
    // Owner admits a single held group. Both forms require its exact step.
    #[serde(alias = "release_all")]
    Release {
        step: StepRef,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Annotate {
    envelope: Option<Envelope>,
    base_revision: Option<u64>,
    request_id: Option<RequestId>,
    shapes: Vec<AnnotationShape>,
}

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum AnnotationShape {
    Absolute(OverlayShape),
    Rectangle {
        normalized_rect: crate::overlay::NormalizedRect,
    },
}

fn params<T: DeserializeOwned>(value: Value) -> Result<T, Value> {
    serde_json::from_value(value).map_err(|err| error(-32602, err.to_string()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Observe {
    include_image: Option<bool>,
    source: Option<ObservationRef>,
    monitor_id: Option<String>,
    max_size: Option<(u32, u32)>,
    roi: Option<Rect>,
    since_observation_id: Option<u64>,
}

fn capture_params(args: Value) -> Result<Observe, Value> {
    // An explicit null selector must never silently widen a capture.
    if args
        .as_object()
        .is_some_and(|fields| fields.values().any(Value::is_null))
    {
        return Err(error(
            -32602,
            "Omit unused capture options instead of passing null",
        ));
    }
    let request: Observe = params(args)?;
    if request.source.is_some()
        && (request.roi.is_none()
            || request.monitor_id.is_some()
            || request.since_observation_id.is_some())
    {
        return Err(error(
            -32602,
            "A source crop requires only roi and optional max_size",
        ));
    }
    if request
        .monitor_id
        .as_ref()
        .is_some_and(|id| id.trim().is_empty())
        || matches!(request.max_size, Some((0, _) | (_, 0)))
        || request
            .roi
            .is_some_and(|roi| roi.width == 0 || roi.height == 0)
    {
        return Err(error(-32602, "Invalid capture region or size"));
    }
    Ok(request)
}

fn blocked(state: SessionState) -> Value {
    let state = json!(state);
    let message = ERR_MCP_BLOCKED.replacen("{}", state.as_str().unwrap(), 1);
    json!({"code":-32001,"message":message,"data":{"state":state}})
}

fn host_error(err: HostError) -> Value {
    match err {
        HostError::Busy(owner) => control_error(ControlError::Busy(owner)),
        HostError::Blocked(state) => blocked(state),
        HostError::Invalid(message) => error(-32602, message),
        HostError::Control(err) => control_error(err),
        _ => error(-32000, err.to_string()),
    }
}

fn control_error(err: ControlError) -> Value {
    match err {
        ControlError::Busy(owner) => json!({
            "code": -32002,
            "message": "Desktop busy. Retry after the active controller finishes.",
            "data": {"state": "busy", "owner": owner}
        }),
        ControlError::Blocked(state) => blocked(state),
        ControlError::InvalidRoi {
            ref monitor_id,
            bounds,
        } => json!({
            "code": -32602, "message": err.to_string(),
            "data": {"monitor_id":monitor_id, "bounds":bounds}
        }),
        ControlError::InvalidRequest(reason)
        | ControlError::Desktop(DesktopError::InvalidInput(reason)) => error(-32602, reason),
        _ => error(-32000, err.to_string()),
    }
}

fn tool_result(data: Value, failed: bool) -> Value {
    json!({
        "content":[{"type":"text","text":data.to_string()}],
        "structuredContent":data,
        "isError":failed,
    })
}

fn envelope(status: &ControlStatus) -> Envelope {
    Envelope {
        session_id: status.session_id.clone(),
        generation_id: status.generation_id,
        scene_revision: status.scene_revision,
        command_id: format!("mcp-{}", status.next_seq),
        seq: status.next_seq,
        observation_id: status.observation_id,
    }
}

impl Dispatcher<'_> {
    async fn call(&self, request: Value) -> Result<Value, Value> {
        let name = request["name"]
            .as_str()
            .ok_or_else(|| error(-32602, "Expected a tool name"))?;
        let args = request
            .get("arguments")
            .cloned()
            .unwrap_or_else(|| json!({}));
        if !args.is_object() {
            return Err(error(-32602, "Expected an arguments object"));
        }
        match name {
            "session_status" if args.get("get_result").is_some() => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Lookup {
                    get_result: RequestId,
                }
                let request_id = params::<Lookup>(args)?.get_result;
                let (_, session) = self.read(false).await?;
                let client = session.client().await?;
                session
                    .result(
                        ExternalRequest::GetResult { client, request_id },
                        request_id,
                        false,
                    )
                    .await
            }
            "session_status" if args.get("take_command").is_some() => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Take {
                    take_command: bool,
                    request_id: RequestId,
                }
                let Take {
                    take_command,
                    request_id,
                } = params(args)?;
                if !take_command {
                    return Err(error(-32602, "Expected take_command=true"));
                }
                let session = self.current().await?;
                let client = session.client().await?;
                session
                    .result(
                        ExternalRequest::TakeCommand { client, request_id },
                        request_id,
                        false,
                    )
                    .await
            }
            "session_status" | "session_stop" | "session_resume" => {
                if args != json!({}) {
                    return Err(error(-32602, "This tool takes no arguments"));
                }
                if name == "session_stop" {
                    self.host.stop().await.map_err(host_error)?;
                }
                let (status, session) = self.read(name == "session_status").await?;
                // A remote read never clears a physical pause.
                if name == "session_resume" && control::blocked(status.state) {
                    return Err(blocked(status.state));
                }
                let mut data = json!(status);
                if name == "session_status"
                    && let Some(caps) = session.status_capabilities().await.map_err(host_error)?
                {
                    // A blocked Owner cannot negotiate crop or semantic access.
                    // Keep its client identity, but probe again on the first resumed read.
                    *session.read_caps.lock().unwrap() = (!control::blocked(status.state))
                        .then_some((caps.client_scope, caps.operations));
                    data["host_capabilities"] = json!(caps);
                }
                Ok(tool_result(data, false))
            }
            "desktop_observe" => self.observe(capture_params(args)?).await,
            // X-RAY: one call for one step, see act_and_look.
            "desktop_act" if crate::island::home().is_some() && looks_after(&args) => {
                self.act_and_look(args).await
            }
            "desktop_act" => self.act(params(args)?).await,
            "overlay_annotate" => self.annotate(params(args)?).await,
            _ => Err(error(-32602, "Unknown tool")),
        }
    }
}

impl ClientSession<'_> {
    async fn client(&self) -> Result<ClientId, Value> {
        self.capabilities()
            .await
            .map_err(host_error)?
            .map(|caps| caps.client_scope)
            .ok_or_else(|| {
                host_error(HostError::Unavailable(
                    "External operations unsupported".into(),
                ))
            })
    }

    async fn external(&self, request: ExternalRequest) -> Result<ExternalReply, Value> {
        let host = self
            .host
            .external()
            .ok_or_else(|| error(-32000, "External operations unsupported"))?;
        let read = matches!(
            request,
            ExternalRequest::Observe { .. } | ExternalRequest::Crop { .. }
        );
        let sent = Instant::now();
        let reply = host.request(request).await;
        // Owner renews at observation access, before capture, crop or traversal can fail.
        let renewed = match &reply {
            Ok(_) => true,
            Err(
                HostError::Io(_)
                | HostError::ProtocolMismatch(_)
                | HostError::Blocked(_)
                | HostError::Control(ControlError::Blocked(_) | ControlError::Unavailable),
            ) => false,
            Err(_) => read,
        };
        if renewed {
            // An expired registration also returns ResultUnavailable on lookup.
            let mut last = self.last_activity.lock().unwrap();
            if sent.duration_since(*last) < control::REGISTRATION_TIMEOUT {
                *last = (*last).max(sent);
            }
        }
        reply.map_err(host_error)
    }
}

impl Dispatcher<'_> {
    async fn status(&self) -> Result<(ControlStatus, Arc<ClientSession<'_>>), Value> {
        let (status, session) = self.read(false).await?;
        if control::blocked(status.state) {
            return Err(blocked(status.state));
        }
        Ok((status, session))
    }

    async fn observe(&self, request: Observe) -> Result<Value, Value> {
        let include_image = request.include_image.unwrap_or(true);
        let observe = |client| ExternalRequest::Observe {
            client,
            include_image,
            monitor_id: request.monitor_id.clone(),
            roi: request.roi,
            max_size: request.max_size,
            since_observation_id: request.since_observation_id,
        };
        // Selectors are independent of registration. Reject before any host I/O.
        observe(ClientId(uuid::Uuid::nil()))
            .validate_selectors()
            .map_err(host_error)?;
        // A legacy daemon cannot negotiate external operations in any Session.
        if !include_image
            && self
                .session
                .lock()
                .unwrap()
                .as_ref()
                .is_some_and(|s| matches!(s.registration.get(), Some(None)))
        {
            return Err(host_error(HostError::Unavailable(
                "semantic_only unavailable".into(),
            )));
        }
        let (status, session) = self.read(true).await?;
        if control::unseen(status.state, status.pause_cause) {
            return Err(blocked(status.state));
        }
        let caps = session.read_capabilities().await.map_err(host_error)?;
        if !include_image {
            let (client, _) = caps.filter(|(_, ops)| ops.semantic_only).ok_or_else(|| {
                host_error(HostError::Unavailable("semantic_only unavailable".into()))
            })?;
            return match session.external(observe(client)).await? {
                ExternalReply::Semantic(snapshot) => {
                    Ok(tool_result(json!({"semantic":snapshot}), false))
                }
                _ => Err(error(-32000, "Expected a semantic snapshot")),
            };
        }

        let (result, viewport) = if let Some((client, ops)) = caps {
            let operation = if let (Some(source), Some(roi)) = (request.source, request.roi) {
                if !ops.crop {
                    return Err(error(-32000, "Crop unavailable"));
                }
                ExternalRequest::Crop {
                    client,
                    source,
                    roi,
                    max_size: request.max_size,
                }
            } else {
                observe(client)
            };
            let ExternalReply::Image { result, viewport } = session.external(operation).await?
            else {
                return Err(error(-32000, "Expected a desktop image"));
            };
            (result, Some(viewport))
        } else {
            if request.source.is_some() {
                return Err(error(-32000, "Crop unavailable"));
            }
            let capture = CaptureRequest {
                monitor_id: request.monitor_id.clone(),
                max_size: request.max_size,
            };
            let since = session
                .views
                .lock()
                .unwrap()
                .last
                .as_ref()
                .filter(|view| {
                    request.since_observation_id == Some(view.id)
                        && status.observation_id == Some(view.id)
                })
                .and_then(|view| view.token.clone());
            (
                self.host
                    .observe_since(capture, request.roi, since)
                    .await
                    .map_err(host_error)?,
                None,
            )
        };
        let mut header = envelope(&status);
        match result {
            ObserveResult::Full(mut obs) => {
                let id = obs.observation_id;
                let bounds = obs.bounds;
                let cropped = request.roi.is_some_and(|roi| roi != obs.bounds);
                let token = obs.take_observe_token();
                let monitor_id = token
                    .as_ref()
                    .and_then(|t| t.monitor_id.clone())
                    .or(request.monitor_id);
                let (mut meta, image) = encode_observation(obs).await?;
                header.observation_id = Some(id);
                meta["monitor_id"] = json!(monitor_id);
                meta["max_size"] = json!(request.max_size);
                meta["roi"] = json!(request.roi);
                meta["envelope"] = json!(header);
                if let Some(viewport) = &viewport {
                    meta["viewport"] = json!(viewport);
                }
                session.views.lock().unwrap().last = Some(SentView {
                    bounds,
                    id,
                    token,
                    source: viewport.map(|v| v.source),
                    cropped,
                });
                Ok(image_result(meta, image))
            }
            ObserveResult::Unchanged { observation_id, .. } => {
                let mut views = session.views.lock().unwrap();
                let view = views
                    .last
                    .as_mut()
                    .filter(|v| Some(v.id) == request.since_observation_id)
                    .ok_or_else(|| error(-32603, "Missing comparison token"))?;
                view.id = observation_id;
                header.observation_id = Some(observation_id);
                let mut meta =
                    json!({"status":"unchanged","observation_id":observation_id,"envelope":header});
                if let Some(viewport) = viewport {
                    meta["viewport"] = json!(viewport);
                    view.source = Some(viewport.source);
                }
                Ok(tool_result(meta, false))
            }
        }
    }
}

impl ClientSession<'_> {
    fn implicit(&self, status: &ControlStatus) -> Envelope {
        let mut header = envelope(status);
        if let Some(view) = self.views.lock().unwrap().last.as_ref() {
            header.observation_id = Some(view.id);
        }
        header
    }

    fn source(
        &self,
        id: RequestId,
        header: Option<&Envelope>,
        status: &ControlStatus,
    ) -> Result<ObservationRef, Value> {
        if header.is_some_and(|h| {
            h.session_id != status.session_id
                || h.generation_id != status.generation_id
                || h.scene_revision != status.scene_revision
        }) {
            return Err(error(-32602, "stale_context"));
        }
        let explicit = header.and_then(|h| h.observation_id);
        let mut views = self.views.lock().unwrap();
        // Resolve an omitted source once. Owner still compares the complete
        // canonical mutation and alone decides whether this is a replay.
        let prior = views.sources.iter().find(|(key, _)| *key == id);
        if let Some((_, source)) = prior
            && explicit.is_none_or(|n| n == source.observation_id.get())
        {
            return Ok(*source);
        }
        let source = views
            .last
            .as_ref()
            .filter(|view| explicit.is_none_or(|n| n == view.id))
            .and_then(|view| view.source)
            .ok_or_else(|| error(-32602, "Observe before a scoped action"))?;
        if prior.is_none() {
            if views.sources.len() == crate::host::MAX_REQUEST_RECORDS {
                views.sources.pop_front();
            }
            views.sources.push_back((id, source));
        }
        Ok(source)
    }
}

/// Single actions only. Turns and held keys have their own way to be followed.
/// X-RAY: a thing that moves, and the picture on which it was pointed at.
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(not(windows), allow(dead_code))]
struct Chase {
    x: f32,
    y: f32,
    ms: u64,
    picture: String,
    bounds: crate::desktop::Rect,
    /// The window in front on that picture. In another one nothing is clicked.
    window: String,
}

/// X-RAY: places to look at, and what to click when one of them changes.
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(not(windows), allow(dead_code))]
struct When {
    ms: u64,
    /// How many clicks at most.
    left: u32,
    /// The first of several calls for the same thing.
    #[serde(default)]
    first: bool,
    bounds: crate::desktop::Rect,
    /// Where the pointer was at the end of the call before, so that no move between two calls is missed.
    #[serde(default)]
    hand: Option<(i32, i32)>,
    /// The window in front on the picture. In another one nothing is clicked.
    window: String,
    places: Vec<crate::when::Place>,
}

fn looks_after(args: &Value) -> bool {
    args.get("request_id").is_none()
        && !["hold", "release", "release_all", "begin_turn", "finish"]
            .iter()
            .any(|scoped| args["action"].get(scoped).is_some())
}

impl Dispatcher<'_> {
    /// X-RAY: do the step, let the screen settle, look, and answer with both.
    /// The Owner asks for a fresh look after a step that it could not prove,
    /// and the frame taken with the step itself is too early for that. This is
    /// the same look that a client would have to ask for, without another
    /// round of the model. A refused step is answered with the screen as well.
    async fn act_and_look(&self, mut args: Value) -> Result<Value, Value> {
        let look = args
            .as_object_mut()
            .and_then(|fields| fields.remove("look"))
            .is_none_or(|look| look != false);
        if let Some(fields) = args.as_object_mut() {
            fields.remove("return_observation");
            // X-RAY sent a picture itself. Its number says which screen this
            // step was decided on, and an older one is refused as always.
            if let Some(seen) = fields.remove("seen") {
                let seen = seen
                    .as_u64()
                    .ok_or_else(|| error(-32602, "seen is the number of a picture"))?;
                let (status, _) = self.status().await?;
                let mut header = envelope(&status);
                header.observation_id = Some(seen);
                fields.insert("envelope".into(), json!(header));
            }
        }
        if let Some(chase) = args.as_object_mut().and_then(|f| f.remove("chase")) {
            return self.chase(params(chase)?, args).await;
        }
        if let Some(when) = args.as_object_mut().and_then(|f| f.remove("when")) {
            return self.when(params(when)?, args).await;
        }
        if let Some(path) = args.as_object_mut().and_then(|f| f.remove("path")) {
            return self.stroke(params(path)?, args).await;
        }
        if !look {
            return self.act_blind(args).await;
        }
        let intent = args["update"]["semantic_action"]["intent"].as_str();
        let settle = if matches!(intent, Some("launch_app" | "open_url")) {
            1200
        } else {
            250
        };
        let done = self.act(params(args)?).await;
        tokio::time::sleep(std::time::Duration::from_millis(settle)).await;
        // Larger pictures only take longer to read.
        let look = params::<Observe>(json!({"max_size":[1568, 1568]}))?;
        // Paused, stopped or waiting for the person: then there is no look.
        let Ok(mut seen) = self.observe(look).await else {
            return done;
        };
        let (said, failed) = match &done {
            Ok(value) => (
                value["content"][0]["text"].clone(),
                value["isError"] == true,
            ),
            Err(error) => (error["message"].clone(), true),
        };
        let Some(content) = seen["content"].as_array_mut() else {
            return done;
        };
        content.insert(0, json!({"type":"text", "text":said}));
        seen["isError"] = json!(failed);
        Ok(seen)
    }

    /// X-RAY: one of several steps that were planned on the same picture. The
    /// next one follows at once, so there is no look and no proof here. Which
    /// window is in front afterwards says whether the plan still fits.
    async fn act_blind(&self, mut args: Value) -> Result<Value, Value> {
        let point = ["click", "move", "scroll"]
            .iter()
            .any(|kind| args["action"][kind]["target"].get("point").is_some())
            || ["from", "to"]
                .iter()
                .all(|end| args["action"]["drag"][end].get("point").is_some());
        if point && let Some(fields) = args.as_object_mut() {
            fields.insert("post_action".into(), json!("client_managed"));
        }
        // No claim about a picture, unless the caller made one: the Owner takes its own first.
        if args.get("envelope").is_none() {
            let (status, _) = self.status().await?;
            let mut header = envelope(&status);
            header.observation_id = None;
            args["envelope"] = json!(header);
        }
        let mut done = self.act(params(args)?).await?;
        #[cfg(windows)]
        if let Some((id, title)) = crate::desktop::win32::title_in_front()
            && let Some(content) = done["content"].as_array_mut()
        {
            content
                .push(json!({"type":"text","text":json!({"front":id,"title":title}).to_string()}));
        }
        done["isError"] = json!(done["isError"] == true);
        Ok(done)
    }

    /// Draws one line through several places with the button held: a drag from
    /// the first to the last one, judged as such, that goes by the others.
    async fn stroke(&self, path: Vec<(f64, f64)>, mut args: Value) -> Result<Value, Value> {
        let inside = |v: f64| (0.0..=1.0).contains(&v);
        if path.len() < 2
            || path.len() > crate::island::STROKE_MOST
            || !path.iter().all(|(x, y)| inside(*x) && inside(*y))
        {
            return Err(error(-32602, "path is 2 to 200 places from 0 to 1"));
        }
        let place = |(x, y): (f64, f64)| json!({"point":{"x":x,"y":y}});
        args["action"] = json!({"drag":{"from":place(path[0]),"to":place(path[path.len() - 1])}});
        args["stroke"] = path.iter().map(|(x, y)| json!({"x":x,"y":y})).collect();
        self.act_blind(args).await
    }

    /// Clicks a thing that moves, again and again, see chase.rs. `args` holds
    /// nothing but the rest of the call. Whatever is not simply done ends it:
    /// a refusal, a pause, or a click that the person has to confirm.
    #[cfg(windows)]
    async fn chase(&self, chase: Chase, args: Value) -> Result<Value, Value> {
        use crate::{chase, desktop::win32::gdi::Dib};
        let began = Instant::now();
        let seen = STANDARD
            .decode(&chase.picture)
            .ok()
            .and_then(|bytes| {
                image::load_from_memory_with_format(&bytes, image::ImageFormat::Jpeg).ok()
            })
            .ok_or_else(|| error(-32602, "The picture cannot be read"))?
            .into_rgba8();
        let (mut x, mut y) = (chase.x, chase.y);
        let mark = chase::mark(&seen, x, y).ok_or_else(|| {
            error(
                -32602,
                "There is no single thing of one colour at that place, use click",
            )
        })?;
        let limit = std::time::Duration::from_millis(chase.ms.min(5_000));
        let epoch = self.status().await?.0.execution_epoch;
        let mut course = chase::Course::default();
        // Seconds from a look to the click on it, learned while it goes on.
        let mut late = 0.12_f32;
        let (mut clicks, mut still, mut gone) = (0, 0, 0);
        let front = || crate::desktop::win32::title_in_front().map(|(id, _)| id);
        let mut over = false;
        let (mut looking, mut acting, mut looks) = (0.0_f32, 0.0_f32, 0);
        let mut last = json!(null);
        while began.elapsed() < limit {
            // Stopped, also when something new was asked for since: this one is over.
            if self.status().await?.0.execution_epoch != epoch {
                return Err(error(-32000, "It was stopped"));
            }
            if front().as_ref() != Some(&chase.window) {
                over = true; // something opened over it
                break;
            }
            // Seen a moment ago: then only the place around it, which is much quicker.
            let near = course
                .known()
                .then(|| chase::around(chase.bounds, mark, x, y));
            if near.is_some() {
                tokio::time::sleep(std::time::Duration::from_millis(12)).await;
            }
            let (area, whole) = (near.unwrap_or(chase.bounds), chase.bounds);
            let looked = Instant::now();
            let at = began.elapsed().as_secs_f32();
            let spot = tokio::task::spawn_blocking(move || {
                Dib::capture(area).map(|frame| chase::find(&frame, area, whole, mark, x, y))
            })
            .await
            .map_err(|e| error(-32000, e.to_string()))?
            .map_err(|e| error(-32000, e.to_string()))?;
            looking += looked.elapsed().as_secs_f32();
            looks += 1;
            let Some(spot) = spot else {
                if near.is_some() {
                    course = chase::Course::default(); // it got out of there: look everywhere
                    continue;
                }
                gone += 1;
                if gone > 12 {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(40)).await;
                continue;
            };
            gone = 0;
            (x, y) = (spot.x, spot.y);
            if !course.saw(spot, at) {
                continue;
            }
            // Only what moves is clicked: another thing of that colour could be a button.
            if !course.moves() {
                still += 1;
                if still > 6 {
                    break;
                }
                continue;
            }
            still = 0;
            let (px, py) = course.ahead(late).unwrap_or((x, y));
            let mut step = args.clone();
            step["action"] =
                json!({"click":{"target":{"point":{"x":px,"y":py}},"button":"left","count":1}});
            if front().as_ref() != Some(&chase.window) {
                over = true;
                break;
            }
            let pressed = Instant::now();
            last = self.act_blind(step).await?;
            acting += pressed.elapsed().as_secs_f32();
            let status = last["structuredContent"]["status"].as_str().unwrap_or("");
            if last["isError"] == true || matches!(status, "reviewing" | "cancelled") {
                return Ok(last);
            }
            clicks += 1;
            // The button goes down a little before the answer is here.
            late += (looked.elapsed().as_secs_f32() - 0.02 - late) * 0.3;
            // What it does after a click is on the screen only a moment later,
            // and until then it would be found where it was.
            course = chase::Course::default();
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
        }
        if last.is_null() {
            return Err(error(
                -32000,
                "It is not on the screen any more, or it does not move",
            ));
        }
        tracing::debug!(clicks, looks, looking, acting, late, "chase");
        if let Some(content) = last["content"].as_array_mut() {
            content.push(json!({"type":"text","text":json!({"over":over,"clicks":clicks,"looks":looks,"looking":looking,"acting":acting,"late":late}).to_string()}));
        }
        Ok(last)
    }

    #[cfg(not(windows))]
    async fn chase(&self, _: Chase, _: Value) -> Result<Value, Value> {
        Err(error(-32000, "Not on this system"))
    }

    /// Looks at a few places and clicks as soon as one of them changes, see
    /// when.rs. Like `chase`, whatever is not simply done ends it.
    #[cfg(windows)]
    async fn when(&self, mut when: When, args: Value) -> Result<Value, Value> {
        let mut acted = 0;
        self.look_and_click(&mut when, args, &mut acted)
            .await
            .map_err(|mut error| {
                error["data"]["acted"] = json!(acted); // what was done before that still counts
                error
            })
    }

    #[cfg(windows)]
    async fn look_and_click(
        &self,
        when: &mut When,
        args: Value,
        acted: &mut u32,
    ) -> Result<Value, Value> {
        use crate::{desktop::win32::gdi::Dib, when::Hand};
        let whole = when.bounds;
        if when.places.is_empty()
            || when.places.len() > crate::when::MOST
            || !when.places.iter().all(crate::when::Place::valid)
            || whole.width == 0
            || whole.height == 0
        {
            return Err(error(-32602, "when has 1 to 4 places from 0 to 1"));
        }
        let began = Instant::now();
        let limit = std::time::Duration::from_millis(when.ms.min(5_000));
        let taken = || json!({"code":-32001,"message":"the person has the mouse"});
        let hand = || Hand::now().ok_or_else(taken); // another desktop is shown, such as the lock screen
        let front = || crate::desktop::win32::title_in_front().map(|(id, _)| id);
        let epoch = self.status().await?.0.execution_epoch;
        let mut at = match when.hand {
            Some(at) => Hand { at, down: false },
            None => hand()?,
        };
        // A click that will not be made is told before the waiting and not after it.
        if when.first {
            let free = std::env::var_os("OPENDIVE_FREE").is_some_and(|v| v == "1");
            for (x, y) in when.places.iter().map(|place| place.click) {
                let point = crate::desktop::NormPoint {
                    x: x.into(),
                    y: y.into(),
                };
                if let Ok((x, y)) = point.to_pixel(whole)
                    && let Some(why) = control::careful::refuses(x, y, free).await
                {
                    return Ok(tool_result(json!({"status":"failed","reason":why}), true));
                }
            }
        }
        let (mut looks, mut why, mut looking, mut longest) = (0, None, 0.0_f32, 0.0_f32);
        let mut acts = Vec::new();
        let mut failed = false;
        let mut before = Instant::now();
        'look: while began.elapsed() < limit && *acted < when.left {
            // Stopped, also when something new was asked for since: this one is over.
            if self.status().await?.0.execution_epoch != epoch {
                return Err(error(-32000, "It was stopped"));
            }
            if at.taken(hand()?) {
                return Err(taken());
            }
            if front().as_ref() != Some(&when.window) {
                why = Some("window".to_owned());
                break;
            }
            let looked = Instant::now();
            let areas = when
                .places
                .iter()
                .map(|place| place.area(whole))
                .collect::<Vec<_>>();
            let pieces = tokio::task::spawn_blocking(move || {
                areas
                    .into_iter()
                    .map(Dib::capture)
                    .collect::<Result<Vec<_>, _>>()
            })
            .await
            .map_err(|e| error(-32000, e.to_string()))?
            .map_err(|e| error(-32000, e.to_string()))?;
            looking += looked.elapsed().as_secs_f32();
            longest = longest.max(before.elapsed().as_secs_f32());
            before = Instant::now();
            looks += 1;
            for (place, piece) in when.places.iter_mut().zip(&pieces) {
                if !place.saw(piece) {
                    continue;
                }
                if front().as_ref() != Some(&when.window) {
                    why = Some("window".to_owned());
                    break 'look;
                }
                if at.taken(hand()?) {
                    return Err(taken());
                }
                let mut step = args.clone();
                let (x, y) = place.click;
                step["unasked"] = json!(when.window);
                // The header belongs to this very run: after a stop, also one with a new start, the Owner refuses it.
                let now = self.status().await?.0;
                if now.execution_epoch != epoch {
                    return Err(error(-32000, "It was stopped"));
                }
                let mut header = envelope(&now);
                header.observation_id = None;
                step["envelope"] = json!(header);
                step["action"] =
                    json!({"click":{"target":{"point":{"x":x,"y":y}},"button":"left","count":1}});
                let pressed = Instant::now();
                let done = self.act_blind(step).await?;
                acts.push(pressed.elapsed().as_millis() as u64);
                let said = done["content"][0]["text"]
                    .as_str()
                    .and_then(|text| serde_json::from_str::<Value>(text).ok())
                    .unwrap_or_default();
                if done["isError"] == true
                    || matches!(
                        said["status"].as_str(),
                        Some("reviewing" | "cancelled" | "planned")
                    )
                {
                    failed = true;
                    let reason = said["reason"].as_str().unwrap_or("the click was refused");
                    why = Some(reason.to_owned());
                    break 'look;
                }
                *acted += 1;
                at = hand()?;
                before = Instant::now();
                if *acted >= when.left {
                    break 'look;
                }
                // What the screen shows now was seen before the click.
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(4)).await;
        }
        tracing::debug!(acted, looks, looking, longest, "when");
        let data = json!({
            "status": if failed { "failed" } else { "executed" },
            "reason": why,
            "when": {"acted":acted,"over":why.is_some(),"places":when.places,"hand":[at.at.0, at.at.1],"looks":looks,"ms":began.elapsed().as_millis() as u64,"looking":looking,"longest":longest,"acts":acts},
        });
        let mut result = tool_result(data, failed);
        if let Some((id, title)) = crate::desktop::win32::title_in_front()
            && let Some(content) = result["content"].as_array_mut()
        {
            content
                .push(json!({"type":"text","text":json!({"front":id,"title":title}).to_string()}));
        }
        Ok(result)
    }

    #[cfg(not(windows))]
    async fn when(&self, _: When, _: Value) -> Result<Value, Value> {
        Err(error(-32000, "Not on this system"))
    }

    async fn act(&self, act: Act) -> Result<Value, Value> {
        let options = SubmitOptions {
            post_action: act.post_action,
            return_observation: act.return_observation,
            careful: act.careful,
            unasked: act.unasked,
            stroke: act.stroke,
        };
        let action = match (act.action, act.update) {
            (Some(McpAction::Legacy(action)), None) => {
                ExternalAction::Update(Update::Ready(action))
            }
            (
                None,
                Some(
                    update @ (Update::Ready(_) | Update::SemanticAction { .. } | Update::Block(_)),
                ),
            ) => ExternalAction::Update(update),
            (Some(McpAction::Scoped(command)), None) if options == SubmitOptions::default() => {
                if let ScopedAction::Hold(hold) = command {
                    ExternalAction::Hold(hold)
                } else {
                    if act.envelope.is_some()
                        || act.coordinates != CoordinateSpace::SourceNormalized
                    {
                        return Err(error(-32602, "Unexpected action coordinates or envelope"));
                    }
                    let request_id = act
                        .request_id
                        .ok_or_else(|| error(-32602, "Missing request_id"))?;
                    let session = self.current().await?;
                    let client = session.client().await?;
                    let request = match command {
                        ScopedAction::BeginTurn {} => {
                            ExternalRequest::BeginTurn { client, request_id }
                        }
                        ScopedAction::Finish { turn_id } => ExternalRequest::Finish {
                            client,
                            request_id,
                            turn_id,
                        },
                        ScopedAction::Release { step } => ExternalRequest::Release {
                            client,
                            request_id,
                            step,
                        },
                        ScopedAction::Hold(_) => unreachable!(),
                    };
                    return session.result(request, request_id, false).await;
                }
            }
            _ => return Err(error(-32602, "Provide one action or semantic update")),
        };
        if let ExternalAction::Update(update) = &action {
            control::ControlValidation::update(update).map_err(control_error)?;
            options
                .validate(Some(GrantOwner::Mcp), update)
                .map_err(host_error)?;
        }
        let (status, session) = self.status().await?;
        if act.return_observation
            && session
                .views
                .lock()
                .unwrap()
                .last
                .as_ref()
                .is_some_and(|v| v.cropped)
        {
            return Err(error(
                -32602,
                "After a crop, omit return_observation and use desktop_observe with roi.",
            ));
        }
        if let Some(request_id) = act.request_id {
            let observation = session.source(request_id, act.envelope.as_ref(), &status)?;
            let client = session.client().await?;
            let action = ActRequest {
                observation,
                coordinates: act.coordinates,
                action,
                options: options.clone(),
            };
            return session
                .result(
                    ExternalRequest::Act {
                        client,
                        request_id,
                        action,
                    },
                    request_id,
                    options.return_observation,
                )
                .await;
        }
        let ExternalAction::Update(update) = action else {
            return Err(error(-32602, "Missing request_id"));
        };
        if act.coordinates != CoordinateSpace::SourceNormalized {
            return Err(error(-32602, "View coordinates require request_id"));
        }
        let header = act.envelope.unwrap_or_else(|| session.implicit(&status));
        let reply = self
            .host
            .submit_with_options(Some(GrantOwner::Mcp), header, update, options.clone())
            .await
            .map_err(host_error)?;
        submission_result(reply, options.return_observation, &session.views).await
    }

    async fn annotate(&self, annotation: Annotate) -> Result<Value, Value> {
        let (status, session) = self.status().await?;
        let base_revision = annotation.base_revision.unwrap_or_else(|| {
            annotation
                .envelope
                .as_ref()
                .map_or(status.scene_revision, |h| h.scene_revision)
        });
        let update = Update::SceneDelta {
            base_revision,
            changes: annotation
                .shapes
                .into_iter()
                .map(|shape| match shape {
                    AnnotationShape::Absolute(shape) => Ok(shape),
                    AnnotationShape::Rectangle { normalized_rect } => {
                        let views = session.views.lock().unwrap();
                        let source = views
                            .last
                            .as_ref()
                            .filter(|v| {
                                annotation
                                    .envelope
                                    .as_ref()
                                    .and_then(|e| e.observation_id)
                                    .is_none_or(|id| id == v.id)
                            })
                            .ok_or_else(|| error(-32602, "stale_context"))?;
                        normalized_rect
                            .resolve(source.bounds)
                            .map_err(|_| error(-32602, "invalid_request"))
                    }
                })
                .collect::<Result<_, _>>()?,
        };
        control::ControlValidation::update(&update).map_err(control_error)?;
        if let Some(request_id) = annotation.request_id {
            if base_revision != status.scene_revision {
                return Err(error(-32602, "stale_context"));
            }
            let observation = session.source(request_id, annotation.envelope.as_ref(), &status)?;
            let client = session.client().await?;
            let Update::SceneDelta { changes, .. } = update else {
                unreachable!()
            };
            let annotation = AnnotationRequest {
                observation,
                coordinates: CoordinateSpace::SourceNormalized,
                changes,
            };
            return session
                .result(
                    ExternalRequest::Annotate {
                        client,
                        request_id,
                        annotation,
                    },
                    request_id,
                    false,
                )
                .await;
        }
        // Legacy scene deltas retain Session ownership across MCP connections.
        // Owner treats them as read-only and never acquires an execution grant.
        let header = annotation
            .envelope
            .unwrap_or_else(|| session.implicit(&status));
        let outcome = self
            .host
            .submit(None, header, update)
            .await
            .map_err(host_error)?;
        submission_result(
            SubmitReply {
                outcome,
                observation: None,
            },
            false,
            &session.views,
        )
        .await
    }
}

impl ClientSession<'_> {
    async fn result(
        &self,
        request: ExternalRequest,
        request_id: RequestId,
        inline: bool,
    ) -> Result<Value, Value> {
        let ExternalReply::Result(state) = self.external(request).await? else {
            return Err(error(-32000, "Expected a request result"));
        };
        match state {
            RequestState::Submitted(reply) => submission_result(*reply, inline, &self.views).await,
            RequestState::Refused(code @ control::RefusalCode::ConfirmationUnavailable) => {
                let mut data = control::ResultMsg::Failed(code.label().into()).wire_payload();
                data["request_id"] = json!(request_id);
                data["state"] = json!(state);
                Ok(tool_result(data, true))
            }
            state => Ok(tool_result(
                json!({"request_id":request_id,"state":state}),
                matches!(state, RequestState::Refused(_)),
            )),
        }
    }
}

async fn submission_result(
    reply: SubmitReply,
    return_observation: bool,
    views: &Mutex<ClientViews>,
) -> Result<Value, Value> {
    let data = match reply.outcome {
        SubmissionOutcome::Applied {
            receipt,
            verification,
        } => {
            let mut data = match &verification {
                Assessment::NotRequested => json!({"status":"executed"}),
                Assessment::Evidence(verdict) => {
                    json!({"status":"verified", "verdict":verdict, "elapsed_ms":receipt.execution_ms})
                }
                Assessment::Unavailable(reason) => {
                    json!({"status":"applied_unverified","reason":reason,"retryable":false})
                }
            };
            data["observation_id"] = json!(receipt.observation_id);
            data["timings"] = json!({
                "queued_ms":receipt.queued_ms,
                "grounding_ms":receipt.grounding_ms,
                "execution_ms":receipt.execution_ms
            });
            if return_observation {
                if let Some(observation) = reply.observation {
                    let id = observation.observation_id;
                    let bounds = observation.bounds;
                    if let Ok((meta, image)) = encode_observation(observation).await {
                        let mut views = views.lock().unwrap();
                        let source =
                            views
                                .last
                                .as_ref()
                                .and_then(|view| view.source)
                                .and_then(|old| {
                                    Some(ObservationRef {
                                        surface_id: old.surface_id,
                                        observation_id: id.try_into().ok()?,
                                    })
                                });
                        views.last = Some(SentView {
                            bounds,
                            id,
                            source,
                            token: None,
                            cropped: false,
                        });
                        data["observation"] = meta;
                        return Ok(image_result(data, image));
                    }
                }
                // Losing the image cannot invalidate an applied receipt or verdict.
                if verification == Assessment::NotRequested {
                    data["status"] = json!("applied_unverified");
                    data["verification"] = json!(verification);
                }
                data["observation_error"] = json!("Post-action observation unavailable");
                data["retryable"] = json!(false);
            }
            data
        }
        SubmissionOutcome::Planned(plan) => {
            let mut data = json!(plan);
            data["status"] = json!("planned");
            data["executed"] = json!(false);
            data
        }
        SubmissionOutcome::Block(outcome) => {
            let planned = matches!(outcome, control::BlockOutcome::Planned { .. });
            let aborted = matches!(outcome, control::BlockOutcome::Aborted { .. });
            let mut data = control::ResultMsg::Block(outcome).wire_payload();
            if planned {
                data["executed"] = json!(false);
            }
            return Ok(tool_result(data, aborted));
        }
        SubmissionOutcome::Reviewing(ReviewId(id)) => json!({
            "status":"reviewing","review_id":id,"reason":"Awaiting confirmation on the desktop"
        }),
        SubmissionOutcome::Rejected(rejection) => {
            return match rejection {
                Rejection::Busy(owner) => Err(host_error(HostError::Busy(owner))),
                Rejection::Blocked(state) => Err(blocked(state)),
                Rejection::Nack {
                    reason,
                    current_generation,
                    current_revision,
                } => Ok(tool_result(
                    json!({"status":"nack","reason":reason,"current_generation":current_generation,"current_revision":current_revision}),
                    true,
                )),
                Rejection::Failed(reason) => Ok(tool_result(
                    control::ResultMsg::Failed(reason).wire_payload(),
                    true,
                )),
                Rejection::Invalid(message) => Err(error(-32602, message)),
            };
        }
    };
    Ok(tool_result(data, false))
}

// One delivered baseline per client plus bounded references for retries.
// Never retain a screenshot or borrow another recipient's history.
#[derive(Default)]
struct ClientViews {
    last: Option<SentView>,
    sources: VecDeque<(RequestId, ObservationRef)>,
}

struct SentView {
    bounds: crate::desktop::Rect,
    source: Option<ObservationRef>,
    id: u64,
    token: Option<ObserveToken>,
    cropped: bool,
}

async fn encode_observation(observation: HostObservation) -> Result<(Value, String), Value> {
    let image = observation.image;
    let ((width, height), data) = tokio::task::spawn_blocking(move || {
        let dimensions = ImageReader::with_format(std::io::Cursor::new(&image), ImageFormat::Jpeg)
            .into_dimensions()?;
        Ok::<_, image::ImageError>((dimensions, STANDARD.encode(image)))
    })
    .await
    .map_err(|_| error(-32603, "Image encoder unavailable"))?
    .map_err(|err| error(-32603, err.to_string()))?;
    let meta = json!({
        "bounds": observation.bounds,
        "monitors": observation.monitors,
        "active_window": observation.active_window,
        "pointer": observation.pointer,
        "width": width,
        "height": height,
        "observation_id": observation.observation_id,
    });
    Ok((meta, data))
}

fn image_result(meta: Value, data: String) -> Value {
    // Clients such as Codex CLI drop the sibling image if structuredContent is present.
    json!({
        "content": [
            {"type": "text", "text": meta.to_string()},
            {"type": "image", "mimeType": "image/jpeg", "data": data},
        ],
        "isError": false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::local::test_host;

    fn tool(id: u64, name: &str, args: Value) -> Value {
        json!({"jsonrpc":"2.0", "id":id, "method":"tools/call", "params":{"name":name, "arguments":args}})
    }

    #[tokio::test]
    async fn view_coordinate_action_and_get_result_dispatch_only_once() {
        let (host, desktop) = test_host().await;
        let dispatcher = Dispatcher::new(&host);
        let response = dispatcher
            .dispatch(tool(
                1,
                "desktop_observe",
                json!({
                    "roi":{"x":-15,"y":5,"width":30,"height":10},"max_size":[15,5]
                }),
            ))
            .await
            .unwrap();
        let meta: Value =
            serde_json::from_str(response["result"]["content"][0]["text"].as_str().unwrap())
                .unwrap();
        let act = tool(
            2,
            "desktop_act",
            json!({
                "request_id":"1", "coordinates":{"view_normalized":meta["viewport"]["view_id"]},
                "action":{"move":{"target":{"point":{"x":0.0,"y":0.0}}}}, "post_action":"client_managed"
            }),
        );
        let applied = dispatcher.dispatch(act.clone()).await.unwrap();
        assert_eq!(applied["result"]["isError"], false, "{applied}");
        let next = dispatcher
            .dispatch(tool(4, "desktop_observe", json!({})))
            .await
            .unwrap();
        assert_eq!(next["result"]["isError"], false);
        assert_eq!(dispatcher.dispatch(act).await.unwrap(), applied);
        let lookup = dispatcher
            .dispatch(tool(3, "session_status", json!({"get_result":"1"})))
            .await
            .unwrap();
        assert_eq!(lookup["result"], applied["result"]);
        let recorded = desktop.recorded();
        let [crate::desktop::Primitive::Move { point }] = recorded.as_slice() else {
            panic!("{recorded:?}")
        };
        assert_eq!(
            point.to_pixel(desktop.observations()[0].bounds).unwrap(),
            (-15, 5)
        );
        dispatcher.retire().await;
        host.stop().await.unwrap();
    }

    /// Reads small pieces of the real screen, but the clicks go to a made-up
    /// desktop: nothing on this computer is moved or pressed.
    /// cargo test --lib -- --ignored --nocapture looks_at_the_real_screen
    #[cfg(windows)]
    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "needs a screen, and nobody at the mouse for a second"]
    async fn looks_at_the_real_screen_often_enough() {
        use crate::desktop::win32::{gdi, title_in_front};
        let (host, desktop) = test_host().await;
        let dispatcher = Dispatcher::new(&host);
        let bounds = gdi::PhysicalPixels::enter().unwrap().workspace().unwrap();
        let front = || title_in_front().unwrap().0;
        let ask = async |window: String, left: u32, places: &Value| {
            let args = json!({"when":{"ms":1000,"left":left,"bounds":bounds,"window":window,"places":places}});
            dispatcher.act_and_look(args).await
        };
        // Somebody may be at the mouse: then once more.
        let until = async |left: u32, places: Value, good: fn(&Value) -> bool| {
            for _ in 0..30 {
                match ask(front(), left, &places).await {
                    Ok(answer) if good(&answer["structuredContent"]) => {
                        return answer["structuredContent"].clone();
                    }
                    other => println!("again: {other:?}"),
                }
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
            panic!("never undisturbed for a second");
        };
        let spots = [(0.2, 0.2), (0.8, 0.2), (0.2, 0.8), (0.8, 0.8)];
        for count in [1, 4] {
            let places = spots[..count]
                .iter()
                .map(|(x, y)| json!({"x":x,"y":y,"click":[0.5, 0.5]}))
                .collect::<Vec<_>>();
            let seen = until(1, json!(places), |seen| {
                seen["when"]["ms"].as_u64().is_some_and(|ms| ms >= 950)
            })
            .await;
            println!("{count} places: {}", seen["when"]);
            assert!(seen["when"]["looks"].as_u64().unwrap() >= 30, "{seen}");
        }
        assert!(desktop.recorded().is_empty());

        // The colour that is there now counts at once, and is clicked once.
        let mut place = json!({"x":0.2,"y":0.2,"click":[0.5, 0.5]});
        let area = params::<crate::when::Place>(place.clone())
            .unwrap()
            .area(bounds);
        let pixel = gdi::Dib::capture(area).unwrap().get_pixel(12, 12).0;
        place["color"] = json!([pixel[0], pixel[1], pixel[2]]);
        let done = until(1, json!([place]), |seen| {
            seen["status"] == "failed" || seen["when"]["acted"] == 1
        })
        .await;
        println!("a click: {done}, {:?}", desktop.recorded());
        assert_eq!(desktop.recorded().is_empty(), done["status"] == "failed");

        let place = json!([{"x":0.5,"y":0.5,"click":[0.5, 0.5]}]);
        let other = ask("0x0".into(), 1, &place).await;
        assert!(
            other.is_err_and(|e| e["code"] == -32001) || {
                let again = ask("0x0".into(), 1, &place).await.unwrap();
                again["structuredContent"]["reason"] == "window"
            }
        );
        host.stop().await.unwrap();
        assert!(ask(front(), 1, &place).await.is_err(), "it was stopped");
    }

    #[tokio::test]
    async fn semantic_selectors_reject_before_ipc_and_unsupported_reads_preserve_the_crop() {
        struct NoRequests;
        impl DaemonIpc for NoRequests {
            fn request(
                &self,
                _: crate::daemon::IpcRequest,
            ) -> futures::future::BoxFuture<'_, io::Result<crate::daemon::IpcResponse>>
            {
                panic!("invalid selector reached the daemon")
            }
        }
        let ipc = IpcHost::new(Arc::new(NoRequests));
        let roi = json!({"x":-10,"y":0,"width":20,"height":20});
        for mut args in [
            json!({"roi":roi}),
            json!({"max_size":[10,10]}),
            json!({"monitor_id":"left"}),
            json!({"since_observation_id":1}),
        ] {
            args["include_image"] = false.into();
            let reply = Dispatcher::new(&ipc)
                .dispatch(tool(1, "desktop_observe", args))
                .await
                .unwrap();
            assert_eq!(reply["error"]["code"], -32602);
        }
        let (host, driver) = test_host().await;
        let dispatcher = Dispatcher::new(&host);
        let status = dispatcher
            .dispatch(tool(1, "session_status", json!({})))
            .await
            .unwrap();
        let ops = &status["result"]["structuredContent"]["host_capabilities"]["operations"];
        assert!(ops["semantic_only"].is_boolean());
        let image = dispatcher
            .dispatch(tool(2, "desktop_observe", json!({"roi":roi})))
            .await
            .unwrap();
        let meta: Value =
            serde_json::from_str(image["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(meta["viewport"]["delivered_raster"], json!([20, 20]));
        if ops["semantic_only"] == false {
            let result = dispatcher
                .dispatch(tool(3, "desktop_observe", json!({"include_image": false})))
                .await
                .unwrap();
            assert_eq!(result["error"]["code"], -32000);
        }
        let act = dispatcher.dispatch(tool(4, "desktop_act", json!({
            "action":{"move":{"target":{"point":{"x":0.1,"y":0.1}}}}, "return_observation":true
        }))).await.unwrap();
        assert_eq!(act["error"]["code"], -32602);
        assert_eq!(driver.observations().len(), 1);
        assert!(driver.recorded().is_empty());
        dispatcher.retire().await;
        host.stop().await.unwrap();
    }

    #[tokio::test]
    async fn lookup_and_release_pass_an_unfinished_hold_on_the_same_pipe() {
        use tokio::time::{Duration, timeout};

        let (host, driver) = test_host().await;
        let (client, server) = io::duplex(8192);
        let (read, write) = io::split(server);
        let task = tokio::spawn(serve_rw(
            host.control().clone(),
            BufReader::new(read),
            write,
        ));
        let (read, mut write) = io::split(client);
        let mut lines = BufReader::new(read).lines();
        let read = async |lines: &mut io::Lines<BufReader<io::ReadHalf<io::DuplexStream>>>| {
            let line = timeout(Duration::from_millis(500), lines.next_line())
                .await
                .unwrap()
                .unwrap()
                .unwrap();
            serde_json::from_str::<Value>(&line).unwrap()
        };
        write_response(
            &mut write,
            tool(
                1,
                "desktop_act",
                json!({"action":{"begin_turn":{}}, "request_id":"1"}),
            ),
        )
        .await
        .unwrap();
        let begin = read(&mut lines).await;
        assert!(
            begin["result"]["structuredContent"]["state"]["begun"].is_object(),
            "{begin}"
        );
        write_response(&mut write, tool(2, "desktop_observe", json!({})))
            .await
            .unwrap();
        assert_eq!(read(&mut lines).await["result"]["isError"], false);
        write_response(&mut write, tool(3, "desktop_act", json!({
            "request_id":"2", "action":{"hold":{"duration_ms":1000,"inputs":{"keys":{"keys":["a"]}}}}
        }))).await.unwrap();
        timeout(Duration::from_millis(500), async {
            while driver.held_keys().is_empty() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        write_response(
            &mut write,
            tool(4, "session_status", json!({"get_result":"2"})),
        )
        .await
        .unwrap();
        let state = read(&mut lines).await;
        assert_eq!(state["id"], 4, "{state}");
        let step = &state["result"]["structuredContent"]["state"]["in_flight"];
        assert!(step["proposal_id"].is_string(), "{state}");
        write_response(
            &mut write,
            tool(
                5,
                "desktop_act",
                json!({
                    "request_id":"3","action":{"release":{"step":step}}
                }),
            ),
        )
        .await
        .unwrap();
        let release = read(&mut lines).await;
        assert_eq!(
            release["result"]["structuredContent"]["state"], "completed",
            "{release}"
        );
        assert_eq!(read(&mut lines).await["id"], 3);
        assert!(driver.held_keys().is_empty());
        write.shutdown().await.unwrap();
        task.await.unwrap().unwrap();
        host.stop().await.unwrap();
    }

    fn contains_key(value: &Value, needle: &str) -> bool {
        match value {
            Value::Object(map) => {
                map.contains_key(needle) || map.values().any(|entry| contains_key(entry, needle))
            }
            Value::Array(items) => items.iter().any(|entry| contains_key(entry, needle)),
            _ => false,
        }
    }

    #[test]
    fn tool_schemas_avoid_one_of_and_keep_action_wire_compatibility() {
        let list = tools();
        assert!(!contains_key(&list, "oneOf"));
        let act = list
            .as_array()
            .unwrap()
            .iter()
            .find(|tool| tool["name"] == "desktop_act")
            .unwrap();
        let action = &act["inputSchema"]["properties"]["action"];
        assert_eq!(action["type"], "object");
        let props = action["properties"].as_object().unwrap();
        for key in [
            "text", "key", "click", "move", "drag", "scroll", "inspect", "wait", "circle", "box",
            "arrow", "label",
        ] {
            assert!(props.contains_key(key), "missing action schema key {key}");
        }
        assert_eq!(props["click"]["properties"]["button"]["type"], "string");
        assert!(
            params::<Act>(json!({
                "action": {
                    "click": {
                        "target": {"point": {"x": 0.5, "y": 0.5}},
                        "button": "left",
                        "count": 1
                    }
                }
            }))
            .is_ok()
        );
        assert!(
            params::<Act>(json!({
                "action": {
                    "circle": {"center": {"x": 0.25, "y": 0.25}, "radius_px": 10.0}
                }
            }))
            .is_ok()
        );
        assert!(params::<Act>(json!({"action": "stop"})).is_ok());
        assert!(params::<Act>(json!({"action": "clear"})).is_ok());
    }

    #[test]
    fn capture_arguments_preserve_monitor_and_resolution() {
        let capture = capture_params(json!({"monitor_id":"right", "max_size":[640, 360]})).unwrap();
        assert_eq!(capture.monitor_id.as_deref(), Some("right"));
        assert_eq!(capture.max_size, Some((640, 360)));
    }

    #[test]
    fn semantic_update_accepts_the_frozen_wire_format_and_rejects_a_remote_confirmation() {
        let update = json!({"semantic_action":{
            "intent":"focus_window", "target":"Notes", "expected_effect":"Notes has focus"
        }});
        let args: Act = params(json!({"update":update})).unwrap();
        assert!(
            matches!(args.update, Some(Update::SemanticAction { target, .. }) if target == "Notes")
        );
        assert!(params::<Act>(json!({"update":update, "confirm":true})).is_err());
    }
}
