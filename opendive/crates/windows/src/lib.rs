#![allow(non_upper_case_globals)] // the constants of UI Automation are named by Windows
//! Windows: what is on the screen through UI Automation, wake-ups from the system's own events, and actions through the
//! controls themselves. Real mouse and key input is used only where a control offers nothing better.
#![cfg(windows)]
pub mod apps;
pub mod capture;
pub mod hooks;
pub mod input;
pub mod ocr;
pub mod uia;
pub mod windows_list;
pub use uia::Desktop;
