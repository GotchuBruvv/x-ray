//! X-RAY: waits for a place on the screen to change, and says so at once. The
//! model says which place, what it waits for and where to click then. Asking it
//! again would take about a second. Nothing of these pictures leaves this
//! computer, and each click still goes to the Owner like any other.
use base64::{Engine, engine::general_purpose::STANDARD};
use image::RgbaImage;
use serde::{Deserialize, Serialize};

use crate::desktop::Rect;

/// Side of the piece that is looked at, in pixels.
const PIECE: u32 = 24;
/// Every so many pixels one is looked at.
const GRID: usize = 2;
/// The model reads a colour from a picture, so it is only about right.
const ABOUT: i16 = 60;
/// How far a pixel may be off, per channel, and still be as it was.
const NEAR: i16 = 38;
/// One in so many pixels has to be different.
const SHARE: usize = 10;
/// More places than this would make each look too slow.
pub const MOST: usize = 4;
/// A hand on the desk shakes the mouse a little. The same as in the Owner.
const SHAKE: i32 = 6;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Place {
    pub x: f32,
    pub y: f32,
    /// None: it waits until the place is not as it was.
    #[serde(default)]
    pub color: Option<[u8; 3]>,
    pub click: (f32, f32),
    /// What was there at the first look. The caller hands it back with the next call.
    #[serde(default)]
    pub was: Option<String>,
    /// It has come true and was acted on. It counts again only after it was over.
    #[serde(default)]
    pub on: bool,
}

impl Place {
    pub fn valid(&self) -> bool {
        [self.x, self.y, self.click.0, self.click.1]
            .iter()
            .all(|v| (0.0..=1.0).contains(v))
    }

    /// The piece of the screen around it.
    pub fn area(&self, whole: Rect) -> Rect {
        let side = PIECE.min(whole.width).min(whole.height);
        let corner = |v: f32, size: u32| {
            ((v * size as f32) as i32 - side as i32 / 2).clamp(0, (size - side) as i32)
        };
        Rect {
            x: whole.x + corner(self.x, whole.width),
            y: whole.y + corner(self.y, whole.height),
            width: side,
            height: side,
        }
    }

    /// Whether what it waits for has come true with this look.
    pub fn saw(&mut self, piece: &RgbaImage) -> bool {
        let now = match self.color {
            Some(color) => about(piece, color),
            None => {
                let seen = coarse(piece);
                match self.was.as_ref().and_then(|was| STANDARD.decode(was).ok()) {
                    Some(was) if was.len() == seen.len() => differs(&was, &seen),
                    _ => {
                        self.was = Some(STANDARD.encode(seen));
                        false
                    }
                }
            }
        };
        let before = std::mem::replace(&mut self.on, now);
        now && !before
    }
}

/// The colour in the middle, taken together from a few pixels.
fn about(piece: &RgbaImage, color: [u8; 3]) -> bool {
    let (cx, cy) = (piece.width() / 2, piece.height() / 2);
    let mut sum = [0i16; 3];
    let mut count = 0;
    for (x, y) in (cy.saturating_sub(2)..=cy + 2)
        .flat_map(|y| (cx.saturating_sub(2)..=cx + 2).map(move |x| (x, y)))
    {
        if let Some(pixel) = piece.get_pixel_checked(x, y) {
            count += 1;
            for (sum, part) in sum.iter_mut().zip(pixel.0) {
                *sum += i16::from(part);
            }
        }
    }
    count > 0
        && sum
            .iter()
            .zip(color)
            .all(|(sum, wanted)| (sum / count - i16::from(wanted)).abs() <= ABOUT)
}

fn coarse(piece: &RgbaImage) -> Vec<u8> {
    piece
        .rows()
        .step_by(GRID)
        .flat_map(|row| row.step_by(GRID).flat_map(|p| [p.0[0], p.0[1], p.0[2]]))
        .collect()
}

fn differs(was: &[u8], now: &[u8]) -> bool {
    let (was, now) = (was.as_chunks::<3>().0, now.as_chunks::<3>().0);
    let other = was
        .iter()
        .zip(now)
        .filter(|(a, b)| (0..3).any(|i| (i16::from(a[i]) - i16::from(b[i])).abs() > NEAR))
        .count();
    other * SHARE >= was.len()
}

/// Where the pointer is, and whether a key or a button is down.
#[derive(Clone, Copy, Debug)]
pub struct Hand {
    pub at: (i32, i32),
    pub down: bool,
}

impl Hand {
    /// Nothing is carried out while it only looks, so the engine does not count
    /// that as work and does not notice that the person has the mouse. This does.
    pub fn taken(self, now: Self) -> bool {
        now.down || (now.at.0 - self.at.0).abs() > SHAKE || (now.at.1 - self.at.1).abs() > SHAKE
    }

    #[cfg(windows)]
    pub fn now() -> Option<Self> {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
        let point = crate::desktop::win32::gdi::PhysicalPixels::enter()
            .and_then(|pixels| pixels.cursor())
            .ok()?;
        Some(Self {
            at: (point.x, point.y),
            // Only whether any is down, never which one.
            down: (1..=254).any(|key| unsafe { GetAsyncKeyState(key) } < 0),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    const WHOLE: Rect = Rect {
        x: 100,
        y: 0,
        width: 1000,
        height: 500,
    };

    fn plain(r: u8, g: u8, b: u8) -> RgbaImage {
        RgbaImage::from_pixel(PIECE, PIECE, Rgba([r, g, b, 255]))
    }

    fn place(color: Option<[u8; 3]>) -> Place {
        Place {
            x: 0.5,
            y: 0.5,
            color,
            click: (0.1, 0.1),
            was: None,
            on: false,
        }
    }

    #[test]
    fn a_colour_counts_once_each_time_it_comes() {
        let mut lamp = place(Some([0x22, 0xbb, 0x33]));
        assert!(!lamp.saw(&plain(200, 40, 40)));
        assert!(lamp.saw(&plain(0x30, 0xa0, 0x45)), "about that green");
        assert!(!lamp.saw(&plain(0x30, 0xa0, 0x45)), "still the same green");
        assert!(!lamp.saw(&plain(120, 120, 120)));
        assert!(lamp.saw(&plain(0x22, 0xbb, 0x33)), "green again");
    }

    #[test]
    fn a_colour_that_is_there_already_counts_at_the_first_look() {
        assert!(place(Some([255, 255, 255])).saw(&plain(250, 250, 250)));
    }

    #[test]
    fn a_change_is_measured_against_the_first_look_also_in_the_next_call() {
        let mut spot = place(None);
        assert!(!spot.saw(&plain(240, 240, 240)), "the first look");
        assert!(!spot.saw(&plain(236, 243, 240)), "noise");
        let mut spot: Place = serde_json::from_value(serde_json::to_value(&spot).unwrap()).unwrap();
        // a letter: only some of the pixels are different
        let mut letter = plain(240, 240, 240);
        for (x, y) in (6..18).flat_map(|y| (8..16).map(move |x| (x, y))) {
            letter.put_pixel(x, y, Rgba([20, 20, 20, 255]));
        }
        assert!(spot.saw(&letter));
        assert!(!spot.saw(&plain(10, 10, 10)), "not as it was, still");
        assert!(!spot.saw(&plain(240, 240, 240)));
        assert!(spot.saw(&letter), "and again");
    }

    #[test]
    fn the_piece_stays_on_the_screen() {
        let mut corner = place(None);
        (corner.x, corner.y) = (1.0, 0.0);
        let area = corner.area(WHOLE);
        assert_eq!((area.x, area.y), (100 + 1000 - PIECE as i32, 0));
        corner.x = 1.2;
        assert!(!corner.valid());
    }

    #[test]
    fn the_mouse_a_click_or_a_key_of_the_person_ends_it() {
        let hand = |x, down| Hand { at: (x, 50), down };
        assert!(!hand(50, false).taken(hand(54, false)), "a shaking desk");
        assert!(hand(50, false).taken(hand(70, false)));
        assert!(hand(50, false).taken(hand(50, true)));
    }
}
