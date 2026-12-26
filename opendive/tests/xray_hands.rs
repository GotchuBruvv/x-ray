//! X-RAY: while the person has the mouse, the screen may be seen and nothing
//! may be pressed. A file of its own, because the folder of X-RAY is set for
//! the whole process.
#![allow(dead_code)]

#[path = "control_support.rs"]
pub mod support;

use std::{
    sync::{Arc, atomic::Ordering},
    time::Duration,
};

use deskdive::{
    control::*,
    desktop::{CaptureRequest, InputKind},
};
use support::*;

#[tokio::test]
async fn the_screen_is_seen_but_not_touched_while_the_person_has_the_mouse() {
    // SAFETY: the only test of this process, before anything else runs in it.
    unsafe { std::env::set_var("OPENDIVE_HOME", std::env::temp_dir()) };
    let io = Arc::new(Harness::default());
    let control = io.start().await;
    control.command("observe".into()).await.unwrap();
    io.physical(InputKind::Motion { dx: 40., dy: 0. });
    let paused = control.status().await.unwrap();
    assert_eq!(paused.state, SessionState::Paused);
    assert_eq!(paused.pause_cause, Some(PauseCause::PhysicalTakeover));

    control.observe(CaptureRequest::default()).await.unwrap();
    let now = control.status().await.unwrap();
    assert_eq!(
        now.state,
        SessionState::Paused,
        "looking takes nothing back"
    );
    assert!(matches!(
        control.submit(envelope(&now), query_click("Save")).await,
        Err(_) | Ok(ResultMsg::Nack { .. })
    ));
    assert!(io.applied.lock().unwrap().is_empty());

    // Pause is pressed while a picture is being taken: nobody gets it.
    io.stall_capture.store(true, Ordering::Relaxed);
    let seer = control.clone();
    let picture = tokio::spawn(async move { seer.observe(CaptureRequest::default()).await });
    tokio::time::sleep(Duration::from_millis(50)).await;
    control.pause().await.unwrap();
    io.stall_capture.store(false, Ordering::Relaxed);
    io.resume_capture.notify_one();
    let seen = tokio::time::timeout(Duration::from_secs(5), picture).await;
    assert!(!matches!(seen, Ok(Ok(Ok(_)))), "a picture after Pause");
    assert_eq!(
        control.status().await.unwrap().pause_cause,
        Some(PauseCause::Operator)
    );
    assert!(control.observe(CaptureRequest::default()).await.is_err());

    // A second Pause and a second Stop are heard as well.
    let mut news = control.events().await.unwrap();
    control.pause().await.unwrap();
    assert!(matches!(
        news.recv().await,
        Ok(SessionEvent::State(SessionState::Paused))
    ));
    control.stop().await.unwrap();
    control.stop().await.unwrap();
    for _ in 0..2 {
        assert!(matches!(
            news.recv().await,
            Ok(SessionEvent::State(SessionState::Terminated))
        ));
    }
}
