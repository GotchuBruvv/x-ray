//! The stop. It does not wait for a model, a window or a lock that an action holds.
//!
//! Every task gets a permit with the number of its epoch. Stopping raises the number. Whoever sends something to the
//! system calls `pass` right before: after a stop it can never succeed again for an old permit.
use std::sync::{
    atomic::{AtomicU64, AtomicU8, Ordering::SeqCst},
    Arc, Condvar, Mutex,
};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Why {
    None = 0,
    Person = 1,
    Takeover = 2,
    Replaced = 3,
}

#[derive(Default)]
struct Inner {
    epoch: AtomicU64,
    why: AtomicU8,
    /// answers to questions, and a way to wake whoever waits for one
    answers: Mutex<Vec<(String, bool)>>,
    wake: Condvar,
}
#[derive(Clone, Default)]
pub struct Gate(Arc<Inner>);
#[derive(Clone)]
pub struct Permit {
    gate: Gate,
    epoch: u64,
}

impl Gate {
    pub fn stop(&self, why: Why) {
        self.0.why.store(why as u8, SeqCst);
        self.0.epoch.fetch_add(1, SeqCst);
        // a poisoned lock must not keep anybody from stopping
        let _held = self.0.answers.lock().unwrap_or_else(|e| e.into_inner());
        self.0.wake.notify_all();
    }
    /// A new task. Permits of earlier ones end here.
    pub fn begin(&self) -> Permit {
        self.stop(Why::Replaced);
        self.0.answers.lock().unwrap_or_else(|e| e.into_inner()).clear();
        Permit { gate: self.clone(), epoch: self.0.epoch.load(SeqCst) }
    }
    pub fn why(&self) -> Why {
        match self.0.why.load(SeqCst) {
            1 => Why::Person,
            2 => Why::Takeover,
            3 => Why::Replaced,
            _ => Why::None,
        }
    }
    pub fn answer(&self, id: &str, yes: bool) {
        self.0.answers.lock().unwrap_or_else(|e| e.into_inner()).push((id.into(), yes));
        self.0.wake.notify_all();
    }
}
impl Permit {
    pub fn alive(&self) -> bool {
        self.gate.0.epoch.load(SeqCst) == self.epoch
    }
    pub fn pass(&self) -> crate::Res<()> {
        if self.alive() { Ok(()) } else { Err(crate::Fault::Cancelled) }
    }
    pub fn why(&self) -> Why {
        self.gate.why()
    }
    /// Waits for the person's answer to one question. No answer in time is a no.
    pub fn ask(&self, id: &str, time: Duration) -> crate::Res<bool> {
        let until = Instant::now() + time;
        let mut answers = self.gate.0.answers.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            self.pass()?;
            if let Some(i) = answers.iter().position(|(a, _)| a == id) {
                return Ok(answers.swap_remove(i).1);
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Ok(false);
            }
            answers = self.gate.0.wake.wait_timeout(answers, left).unwrap_or_else(|e| e.into_inner()).0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nothing_passes_after_a_stop_in_any_thread() {
        for _ in 0..200 {
            let gate = Gate::default();
            let permit = gate.begin();
            let stopped = Arc::new(AtomicU64::new(0));
            let late = Arc::new(AtomicU64::new(0));
            let hands: Vec<_> = (0..4)
                .map(|_| {
                    let (p, s, l) = (permit.clone(), stopped.clone(), late.clone());
                    std::thread::spawn(move || loop {
                        let was = s.load(SeqCst);
                        if p.pass().is_err() { break; }
                        if was == 1 { l.fetch_add(1, SeqCst); }
                    })
                })
                .collect();
            gate.stop(Why::Person);
            stopped.store(1, SeqCst);
            for h in hands { h.join().unwrap(); }
            assert_eq!(late.load(SeqCst), 0);
        }
    }
    #[test]
    fn a_question_ends_with_the_stop_and_an_answer_counts_once() {
        let gate = Gate::default();
        let p = gate.begin();
        gate.answer("a", true);
        assert_eq!(p.ask("a", Duration::from_millis(5)), Ok(true));
        assert_eq!(p.ask("a", Duration::from_millis(5)), Ok(false));
        let g = gate.clone();
        let t = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(20)); g.stop(Why::Person) });
        let at = Instant::now();
        assert_eq!(p.ask("b", Duration::from_secs(9)), Err(crate::Fault::Cancelled));
        assert!(at.elapsed() < Duration::from_secs(1));
        t.join().unwrap();
        assert!(gate.begin().alive() && !p.alive());
    }
}
