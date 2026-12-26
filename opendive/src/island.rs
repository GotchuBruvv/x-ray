//! X-RAY's dynamic island as DeskDive's face. Only used when X-RAY starts the
//! daemon with `OPENDIVE_ISLAND=1`: JSON lines on stdin and stdout, nothing else.
//!
//! The native HUD keeps what needs its guarantees: marks on the screen and the
//! `Confirm` card, whose click has to come from a real mouse. Nothing in this
//! protocol can approve a review.
use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicBool, AtomicU64, Ordering},
};

use futures::{future::BoxFuture, stream::BoxStream};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    sync::mpsc,
};

use crate::{
    control::{Action, CommandOrigin, ControlError, Envelope, SessionEvent, SessionState, Update},
    daemon::DaemonServer,
    desktop::{InputSource, NormPoint},
    overlay::{
        CaptureStrategy, ConfirmPreview, FrameTapState, HudContext, HudCue, HudCueKind, HudPhase,
        Overlay, OverlayError, OverlayEvent, PillState, PresentationSlot, PresentationTicket,
        Scene, TrustedPresentation, panel,
    },
    tray::TrayAvailability,
};

static OUT: OnceLock<mpsc::UnboundedSender<Value>> = OnceLock::new();

pub fn enabled() -> bool {
    std::env::var_os("OPENDIVE_ISLAND").is_some_and(|v| v == "1")
}

/// The person switched on "Do everything without asking" in X-RAY. It is read
/// when the daemon starts: no request, model or page can switch it on.
/// Passwords stay with the person, and every way to stop stays too.
pub fn free() -> bool {
    enabled() && std::env::var_os("OPENDIVE_FREE").is_some_and(|v| v == "1")
}

/// The places between the two ends of the next drag, for a line that is drawn
/// by hand. The drag itself goes the usual way through every check; only one
/// with exactly these ends takes them, and never more than once.
static STROKE: std::sync::Mutex<Vec<NormPoint>> = std::sync::Mutex::new(Vec::new());
pub const STROKE_MOST: usize = 200;

pub fn stroke(points: Vec<NormPoint>) {
    *STROKE.lock().unwrap_or_else(|e| e.into_inner()) = points;
}

pub fn between(from: NormPoint, to: NormPoint) -> Vec<NormPoint> {
    let points = std::mem::take(&mut *STROKE.lock().unwrap_or_else(|e| e.into_inner()));
    // After Confirm the ends were turned into pixels and back, which moves them by up to one.
    let near = |a: &NormPoint, b: NormPoint| (a.x - b.x).abs() < 2e-3 && (a.y - b.y).abs() < 2e-3;
    match points.as_slice() {
        [first, middle @ .., last] if near(first, from) && near(last, to) => middle.to_vec(),
        _ => Vec::new(),
    }
}

/// A copy with its own folder never shares a pipe or settings with a DeskDive
/// that the person installed themselves.
pub fn home() -> Option<std::path::PathBuf> {
    std::env::var_os("OPENDIVE_HOME")
        .map(std::path::PathBuf::from)
        .filter(|path| path.is_absolute())
}

fn tell(value: Value) {
    if let Some(out) = OUT.get() {
        let _ = out.send(value);
    }
}

fn phase(phase: HudPhase) -> &'static str {
    match phase {
        HudPhase::Thinking => "Thinking",
        HudPhase::Locating => "Looking",
        HudPhase::Moving => "Moving the mouse",
        HudPhase::Clicking => "Clicking",
        HudPhase::Dragging => "Dragging",
        HudPhase::Scrolling => "Scrolling",
        HudPhase::Typing => "Typing",
        HudPhase::Checking => "Checking",
    }
}

fn cue(kind: &HudCueKind) -> Option<Value> {
    match kind {
        HudCueKind::Partial(text) => Some(json!({"ev":"heard","text":text})),
        HudCueKind::Phase(p) => Some(json!({"ev":"step","text":phase(*p)})),
        HudCueKind::Shortcut(keys) => Some(json!({"ev":"step","text":format!("Pressing {keys}")})),
        HudCueKind::ActionFinished => Some(json!({"ev":"stepped"})),
        _ => None,
    }
}

/// The island says by itself what goes on and why it waits. Only a card with
/// something to answer, and the note that a picture is saved, are DeskDive's.
fn quiet(mut context: HudContext) -> HudContext {
    context.notice = context
        .notice
        .filter(|key| *key == crate::i18n::MsgKey::StillExportSaving);
    context.pause_cause = None;
    context.error_pause = false;
    context
}

/// DeskDive shows a pill that says "Stopped" even when its pill is switched off,
/// and nothing on it can close it. The island says that, so here nothing is left.
fn unseen(mut scene: Scene) -> Scene {
    if scene.pill == PillState::Terminated {
        scene.pill = PillState::Ready;
        scene.shapes.clear();
    }
    MARKED.store(!scene.shapes.is_empty(), Ordering::SeqCst);
    scene
}

/// Whether a live model has drawn something that is still there.
static MARKED: AtomicBool = AtomicBool::new(false);
/// So long its marks stay when the work is over. The same as in dive-canvas.ts.
const MARKS_LAST: std::time::Duration = std::time::Duration::from_secs(12);

/// Takes the marks of a request away a while after it, unless something came since.
async fn fade(server: &DaemonServer, stops: u64, came: u64) {
    tokio::time::sleep(MARKS_LAST).await;
    if !MARKED.load(Ordering::SeqCst)
        || STOPS.load(Ordering::SeqCst) != stops
        || CAME.load(Ordering::SeqCst) != came
    {
        return;
    }
    let control = server.control();
    let Ok(now) = control.status().await else {
        return;
    };
    if matches!(now.state, SessionState::Ready | SessionState::Listening) {
        let header = Envelope {
            session_id: now.session_id,
            generation_id: now.generation_id,
            scene_revision: now.scene_revision,
            command_id: format!("fade-{}", now.next_seq),
            seq: now.next_seq,
            observation_id: now.observation_id,
        };
        let _ = control.submit(header, Update::Ready(Action::Clear)).await;
    }
}

static CLICKS: OnceLock<mpsc::UnboundedSender<()>> = OnceLock::new();

/// A button of the person's own mouse went down, and not on a card of DeskDive.
/// Its own clicks carry its mark, and those of other programs are injected.
#[cfg(any(windows, test))]
pub(crate) fn own_click(source: InputSource, pressed: bool, on_overlay: bool) -> bool {
    source == InputSource::Physical && pressed && !on_overlay
}

/// Called where Windows tells of the click, so it must not wait for anything.
#[cfg(windows)]
pub(crate) fn clicked(window: windows_sys::Win32::Foundation::HWND) {
    if let Some(clicks) = CLICKS.get()
        && !on_island(window)
    {
        let _ = clicks.send(());
    }
}

/// The island and the notes: windows of X-RAY that stay in front of all others.
/// Its ordinary window is a program like any other.
#[cfg(windows)]
fn on_island(window: windows_sys::Win32::Foundation::HWND) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GA_ROOT, GWL_EXSTYLE, GetAncestor, GetWindowLongPtrW, GetWindowThreadProcessId,
        WS_EX_TOPMOST,
    };
    static APP: OnceLock<u32> = OnceLock::new();
    let app = *APP.get_or_init(|| {
        std::env::var("OPENDIVE_APP")
            .ok()
            .and_then(|pid| pid.parse().ok())
            .unwrap_or(0)
    });
    let root = unsafe { GetAncestor(window, GA_ROOT) };
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(root, &mut pid) };
    app != 0
        && pid == app
        && unsafe { GetWindowLongPtrW(root, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST != 0
}

/// The native overlay, with everything it is told also passed to the island.
pub struct IslandOverlay(Arc<dyn Overlay>);

impl IslandOverlay {
    pub fn wrap(inner: Arc<dyn Overlay>) -> Arc<dyn Overlay> {
        // The island is the always visible indicator that a tray icon would be.
        inner.set_tray_availability(TrayAvailability::Available);
        Arc::new(Self(inner))
    }
}

type Done<'a> = BoxFuture<'a, Result<(), OverlayError>>;

impl Overlay for IslandOverlay {
    fn presentation_slot(&self) -> &PresentationSlot {
        self.0.presentation_slot()
    }
    fn active_trusted(&self) -> Option<TrustedPresentation> {
        self.0.active_trusted()
    }
    fn present_reserved(&self, s: Scene, c: HudContext, t: PresentationTicket) -> Done<'_> {
        self.0.present_reserved(s, quiet(c), t)
    }
    fn present_trusted(&self, s: Scene, c: HudContext, card: TrustedPresentation) -> Done<'_> {
        if let TrustedPresentation::DesktopReview { prompt, .. } = &card {
            tell(json!({"ev":"review","text":prompt.details.fallback_summary()}));
        }
        self.0.present_trusted(s, quiet(c), card)
    }
    fn present_dry_run(&self, s: Scene, c: HudContext, steps: Vec<ConfirmPreview>) -> Done<'_> {
        self.0.present_dry_run(s, quiet(c), steps)
    }
    // Without a pill of its own DeskDive takes itself for hidden, and then it
    // could not ask. The island is what is visible, and a card comes up anyway.
    fn supports_confirmation(&self) -> bool {
        self.0.can_show_cards()
    }
    fn is_visible_surface(&self) -> bool {
        self.0.can_show_cards()
    }
    fn can_show_cards(&self) -> bool {
        self.0.can_show_cards()
    }
    fn bind_frame_tap(&self, connection: crate::surface::LocalConnection) {
        self.0.bind_frame_tap(connection)
    }
    fn set_frame_tap(&self, state: FrameTapState) -> Done<'_> {
        self.0.set_frame_tap(state)
    }
    // The island has the settings, so the panel of the HUD stays closed.
    fn toggle_quick_panel(&self) {}
    fn present_hud(&self, scene: Scene, context: HudContext) -> Done<'_> {
        self.0.present_hud(unseen(scene), quiet(context))
    }
    fn finish_hud(&self, scene: Scene, context: HudContext) -> Done<'_> {
        self.0.finish_hud(unseen(scene), quiet(context))
    }
    fn invalidate_feedback(&self, generation_id: u64) {
        self.0.invalidate_feedback(generation_id)
    }
    fn feedback(&self, hint: HudCue) {
        if let Some(value) = cue(&hint.kind) {
            tell(value);
        }
        self.0.feedback(hint)
    }
    fn set_motion_trail(&self, enabled: bool) {
        self.0.set_motion_trail(enabled)
    }
    fn start_visual_replay(&self, steps: crate::telemetry::history::HistorySteps) -> Done<'_> {
        self.0.start_visual_replay(steps)
    }
    fn cancel_visual_replay(&self) {
        self.0.cancel_visual_replay()
    }
    fn set_locale(&self, locale: crate::i18n::Locale) {
        self.0.set_locale(locale)
    }
    fn set_skin(&self, skin: crate::config::SkinId) {
        self.0.set_skin(skin)
    }
    fn set_hud_anchor(&self, anchor: crate::config::HudAnchor) {
        self.0.set_hud_anchor(anchor)
    }
    fn set_hud_style(&self, style: crate::config::HudStyle) {
        self.0.set_hud_style(style)
    }
    // Always available here: see `wrap`.
    fn set_tray_availability(&self, _: TrayAvailability) {}
    fn set_quick_panel(&self, panel: panel::QuickPanel) {
        self.0.set_quick_panel(panel)
    }
    fn set_companion_outcome(&self, outcome: crate::control::CommandOutcome) {
        self.0.set_companion_outcome(outcome)
    }
    fn panel_actions(&self) -> BoxStream<'static, panel::PanelAction> {
        self.0.panel_actions()
    }
    fn hud_diagnostics(&self) -> Option<(f32, CaptureStrategy)> {
        self.0.hud_diagnostics()
    }
    fn clear_trusted(&self, presentation_id: u64) -> Done<'_> {
        self.0.clear_trusted(presentation_id)
    }
    fn present(&self, scene: Scene) -> Done<'_> {
        self.0.present(unseen(scene))
    }
    fn events(&self) -> BoxStream<'static, Result<OverlayEvent, OverlayError>> {
        self.0.events()
    }
    fn hide_for_capture(&self) -> Done<'_> {
        self.0.hide_for_capture()
    }
    fn restore_after_capture(&self) -> Done<'_> {
        self.0.restore_after_capture()
    }
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "cmd", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    /// A request, or a change to the one that runs. The session goes on.
    Say {
        id: u64,
        text: String,
    },
    /// Get ready to act again after a stop or after the person took over.
    Resume,
    /// Go on after a fault. `refused`: the person said no to one step.
    Recover {
        #[serde(default)]
        refused: bool,
    },
    Pause,
    Stop,
    Mute {
        on: bool,
    },
    /// Forget the conversation so far.
    Reset,
}

/// Goes up with every stop. A request from before it must not begin after it.
static STOPS: AtomicU64 = AtomicU64::new(0);
/// The requests that came, and those that had their turn.
static CAME: AtomicU64 = AtomicU64::new(0);
static SERVED: AtomicU64 = AtomicU64::new(0);

async fn ready(server: &DaemonServer) -> Result<(), ControlError> {
    let control = server.control();
    let now = control.status().await?;
    #[cfg(windows)]
    if now.state == SessionState::Paused && hands(now.pause_cause) {
        return Ok(()); // the mouse stays theirs: see `let_go`
    }
    if matches!(
        now.state,
        SessionState::Paused | SessionState::Terminated | SessionState::Editing
    ) {
        control.resume().await?;
    }
    Ok(())
}

/// New words do not take the mouse from the person: the request waits for it.
#[cfg(windows)]
async fn let_go(server: &DaemonServer, stops: u64, place: u64) {
    // In the order in which they were said.
    while SERVED.load(Ordering::SeqCst) != place {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    while STOPS.load(Ordering::SeqCst) == stops
        && !server.cancellation_token().is_cancelled()
        && server
            .control()
            .status()
            .await
            .is_ok_and(|now| now.state == SessionState::Paused && hands(now.pause_cause))
    {
        wait_for_hands(server);
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
}

/// Not when it was stopped, or paused by the person, while the request waited.
async fn admitted(server: &DaemonServer, stops: u64) -> Result<bool, ControlError> {
    let state = server.control().status().await?.state;
    Ok(STOPS.load(Ordering::SeqCst) == stops
        && !matches!(state, SessionState::Paused | SessionState::Terminated))
}

async fn say(server: &DaemonServer, text: String) -> Result<Value, ControlError> {
    let control = server.control();
    let report = control
        .command_report(CommandOrigin::LocalText, text)
        .await?;
    Ok(json!({"outcome":report.outcome}))
}

/// In the order in which they came. Only the work of a request itself goes on beside the next ones.
async fn obey(server: &DaemonServer, request: Request) {
    let control = server.control();
    let result = match request {
        Request::Say { id, text } => {
            let stops = STOPS.load(Ordering::SeqCst);
            let place = CAME.fetch_add(1, Ordering::SeqCst);
            let ready = ready(server).await;
            let server = server.clone();
            tokio::spawn(async move {
                #[cfg(windows)]
                let_go(&server, stops, place).await;
                #[cfg(not(windows))]
                let _ = place;
                let admitted = match ready {
                    Ok(()) => admitted(&server, stops).await,
                    Err(error) => Err(error),
                };
                // Nothing may wait between this and the request itself: the next one comes after it.
                SERVED.fetch_add(1, Ordering::SeqCst);
                let result = match admitted {
                    Ok(true) => say(&server, text).await,
                    Ok(false) => Ok(json!({"outcome":"stopped"})),
                    Err(error) => Err(error),
                };
                let mut done = result
                    .unwrap_or_else(|error| json!({"outcome":"failed","text":error.to_string()}));
                #[cfg(windows)]
                if let Ok(now) = server.control().status().await {
                    // cut off by the person's hands, and not by a stop
                    done["hands"] =
                        (now.state == SessionState::Paused && hands(now.pause_cause)).into();
                }
                done["ev"] = "done".into();
                done["id"] = id.into();
                tell(done);
                fade(&server, stops, place + 1).await;
            });
            return;
        }
        Request::Resume => control.resume().await,
        Request::Recover { refused } => control.recover(refused).await,
        Request::Pause => control.pause().await,
        Request::Stop => {
            STOPS.fetch_add(1, Ordering::SeqCst);
            control.stop().await
        }
        Request::Mute { on } => control.set_muted(on).await,
        Request::Reset => control
            .reset_session(crate::control::SessionResetReason::UserRequested)
            .await
            .map(|_| ()),
    };
    if let Err(error) = result {
        tell(json!({"ev":"error","text":error.to_string()}));
    }
}

/// How long the person has to leave the mouse and the keyboard alone before
/// OpenDive goes on. Only Esc twice, Stop or a word ends its work.
#[cfg(windows)]
const HANDS_OFF: u32 = 900;

#[cfg(windows)]
fn idle_ms() -> u32 {
    use windows_sys::Win32::{
        System::SystemInformation::GetTickCount,
        UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO},
    };
    // A button that is held down and does not move is still in use.
    if [1, 2, 4, 5, 6]
        .into_iter()
        .any(|button| unsafe { GetAsyncKeyState(button) } < 0)
    {
        return 0;
    }
    let mut last = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if unsafe { GetLastInputInfo(&mut last) } == 0 {
        return 0;
    }
    unsafe { GetTickCount() }.wrapping_sub(last.dwTime)
}

#[cfg(windows)]
fn hands(cause: Option<crate::control::PauseCause>) -> bool {
    use crate::control::PauseCause::{ExternalInput, PhysicalTakeover};
    matches!(cause, Some(PhysicalTakeover | ExternalInput))
}

/// The person has the mouse. It is theirs as long as they use it.
#[cfg(windows)]
fn wait_for_hands(server: &DaemonServer) {
    static WAITING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if WAITING.swap(true, Ordering::SeqCst) {
        return;
    }
    let (server, stops) = (server.clone(), STOPS.load(Ordering::SeqCst));
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            let mine =
                STOPS.load(Ordering::SeqCst) == stops
                    && !server.cancellation_token().is_cancelled()
                    && server.control().status().await.is_ok_and(|now| {
                        now.state == SessionState::Paused && hands(now.pause_cause)
                    });
            if !mine {
                break;
            }
            if idle_ms() >= HANDS_OFF {
                let _ = server.control().resume_after_hands().await;
                break;
            }
        }
        WAITING.store(false, Ordering::SeqCst);
    });
}

/// Each stop is told exactly once, from its own event: X-RAY counts them, and
/// a second line would end what was asked for after the stop.
fn untold(state: SessionState, click: bool) -> bool {
    !click && state == SessionState::Terminated
}

/// `click`: told because the person clicked, and no news of the state itself.
async fn state(server: &DaemonServer, click: bool) {
    if let Ok(status) = server.control().status().await {
        if untold(status.state, click) {
            return;
        }
        #[cfg(windows)]
        if status.state == SessionState::Paused && hands(status.pause_cause) {
            wait_for_hands(server);
        }
        let mut line = json!({"ev":"state","state":status.state,"cause":status.pause_cause,"error":status.error_pause});
        if click {
            line["click"] = true.into();
        }
        tell(line);
    }
}

/// Runs until X-RAY closes the pipe. The daemon ends with it, so nothing can
/// go on using the computer after the app is gone.
pub async fn serve(server: DaemonServer) {
    let cancel = server.cancellation_token();
    let _guard = cancel.clone().drop_guard();
    let (tx, mut rx) = mpsc::unbounded_channel::<Value>();
    if OUT.set(tx).is_err() {
        return;
    }
    let writer = tokio::spawn(async move {
        let mut out = tokio::io::stdout();
        while let Some(value) = rx.recv().await {
            let mut line = value.to_string();
            line.push('\n');
            if out.write_all(line.as_bytes()).await.is_err() || out.flush().await.is_err() {
                break;
            }
        }
    });
    let Ok(mut events) = server.control().events().await else {
        return;
    };
    let (pressed, mut clicks) = mpsc::unbounded_channel();
    let _ = CLICKS.set(pressed);
    tell(json!({"ev":"ready"}));
    state(&server, false).await;
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            Some(()) = clicks.recv() => state(&server, true).await,
            line = lines.next_line() => match line {
                Ok(Some(line)) => match serde_json::from_str::<Request>(&line) {
                    Ok(request) => obey(&server, request).await,
                    Err(_) => tell(json!({"ev":"error","text":"Unknown request."})),
                },
                _ => break,
            },
            event = events.recv() => match event {
                Ok(SessionEvent::State(SessionState::Terminated)) => {
                    // Esc twice is a stop too. Not when new words have begun a session already.
                    if server.control().status().await.is_ok_and(|now| now.state == SessionState::Terminated) {
                        STOPS.fetch_add(1, Ordering::SeqCst);
                    }
                    tell(json!({"ev":"state","state":SessionState::Terminated,"cause":null,"error":false}));
                }
                Ok(SessionEvent::State(_)) => state(&server, false).await,
                Ok(SessionEvent::Text(text)) => tell(json!({"ev":"text","text":text})),
                Ok(SessionEvent::Error(text)) => tell(json!({"ev":"error","text":text})),
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => state(&server, false).await,
                Err(_) => break,
            },
        }
    }
    writer.abort();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_request_can_approve_a_review() {
        for text in [
            r#"{"cmd":"confirm"}"#,
            r#"{"cmd":"answer","yes":true}"#,
            r#"{"cmd":"say","id":1,"text":"a","confirm":true}"#,
        ] {
            assert!(serde_json::from_str::<Request>(text).is_err(), "{text}");
        }
        assert_eq!(
            serde_json::from_str::<Request>(r#"{"cmd":"say","id":1,"text":"a"}"#).unwrap(),
            Request::Say {
                id: 1,
                text: "a".into()
            }
        );
    }

    #[test]
    fn the_hud_shows_no_words_of_its_own_beside_the_island() {
        use crate::i18n::MsgKey;
        for key in [
            MsgKey::HudAutoHidden,
            MsgKey::ConfirmationUnavailable,
            MsgKey::ExternalWorking,
        ] {
            let context = quiet(HudContext {
                notice: Some(key),
                error_pause: true,
                ..Default::default()
            });
            assert!(context.notice.is_none() && !context.error_pause);
        }
        let saving = quiet(HudContext {
            notice: Some(MsgKey::StillExportSaving),
            ..Default::default()
        });
        assert!(saving.notice.is_some());
    }

    #[test]
    fn each_stop_is_told_once_and_a_click_always() {
        assert!(untold(SessionState::Terminated, false));
        assert!(!untold(SessionState::Terminated, true));
        assert!(!untold(SessionState::Paused, false) && !untold(SessionState::Ready, false));
    }

    #[test]
    fn nothing_is_left_on_the_screen_after_a_stop() {
        let scene = |pill| Scene {
            revision: 1,
            bounds: crate::desktop::Rect {
                x: 0,
                y: 0,
                width: 100,
                height: 100,
            },
            shapes: vec![crate::overlay::OverlayShape::Circle {
                center: NormPoint { x: 0.5, y: 0.5 },
                radius_px: 9.0,
            }],
            pill,
        };
        let stopped = unseen(scene(PillState::Terminated));
        assert!(stopped.pill == PillState::Ready && stopped.shapes.is_empty());
        let works = unseen(scene(PillState::Running));
        assert!(works.pill == PillState::Running && works.shapes.len() == 1);
    }

    #[test]
    fn only_a_press_of_the_persons_own_mouse_is_a_click() {
        use InputSource::*;
        assert!(own_click(Physical, true, false));
        assert!(!own_click(Synthetic, true, false), "its own");
        assert!(!own_click(ExternalInjected, true, false), "of a program");
        assert!(!own_click(Physical, false, false), "letting go");
        assert!(!own_click(Physical, true, true), "on the Confirm card");
    }

    #[test]
    fn cues_become_plain_words() {
        assert_eq!(
            cue(&HudCueKind::Phase(HudPhase::Typing)).unwrap()["text"],
            "Typing"
        );
        assert!(cue(&HudCueKind::Pointer { at: (1, 2) }).is_none());
    }
}

#[cfg(test)]
mod hands_tests {
    use crate::control::{PauseCause, SessionState::*, blocked, unseen};

    #[test]
    fn only_the_hands_of_the_person_leave_the_screen_to_be_seen() {
        // Without a folder of X-RAY it is DeskDive as it was.
        let ours = crate::island::home().is_some();
        for cause in [PauseCause::PhysicalTakeover, PauseCause::ExternalInput] {
            assert_eq!(unseen(Paused, Some(cause)), !ours);
            assert!(blocked(Paused), "nothing is pressed meanwhile");
            assert!(unseen(Terminated, Some(cause)) && unseen(Reviewing, Some(cause)));
        }
        for cause in [
            None,
            Some(PauseCause::Operator),
            Some(PauseCause::MonitorLost),
        ] {
            assert!(unseen(Paused, cause));
        }
        assert!(!unseen(Ready, None));
    }
}

#[cfg(test)]
mod stroke_tests {
    use super::*;

    #[test]
    fn only_the_drag_with_the_same_ends_takes_the_places() {
        let p = |x, y| NormPoint { x, y };
        let line = || vec![p(0.1, 0.1), p(0.5, 0.2), p(0.9, 0.9)];
        stroke(line());
        assert!(between(p(0.2, 0.1), p(0.9, 0.9)).is_empty());
        assert!(
            between(p(0.1, 0.1), p(0.9, 0.9)).is_empty(),
            "gone after the first drag"
        );
        stroke(line());
        let middle = between(p(0.1, 0.1), p(0.9, 0.9));
        assert_eq!(middle.len(), 1);
        assert!(between(p(0.1, 0.1), p(0.9, 0.9)).is_empty(), "never twice");
    }
}
