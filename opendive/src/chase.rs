//! X-RAY: follows a thing that moves. A model needs about a second for a
//! picture, and by then such a thing is somewhere else. So the model only says
//! which thing it means, and the thing is found again here by its colour and
//! size, many times a second. Nothing of these pictures leaves this computer,
//! and each click still goes to the Owner like any other.
use std::collections::VecDeque;

use image::RgbaImage;

use crate::desktop::Rect;

/// Every so many pixels one is looked at.
const GRID: u32 = 4;
/// How far a colour may be off, per channel.
const NEAR: i16 = 38;
/// Larger than this share of the screen is a background and not a thing.
const LARGEST: f32 = 0.06;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    color: [i16; 3],
    /// Share of the screen that it covers.
    share: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    /// Middle of the thing, in shares of the width and the height.
    pub x: f32,
    pub y: f32,
    share: f32,
}

fn like(pixel: &[u8], color: [i16; 3]) -> bool {
    (0..3).all(|i| (i16::from(pixel[i]) - color[i]).abs() <= NEAR)
}

/// The connected patches of this colour, on a grid of `step` pixels.
fn patches(frame: &RgbaImage, color: [i16; 3], step: u32) -> Vec<Spot> {
    let (width, height) = (frame.width() / step, frame.height() / step);
    let data = frame.as_raw();
    let mut open = (0..height)
        .flat_map(|y| (0..width).map(move |x| (x, y)))
        .map(|(x, y)| {
            like(
                &data[((y * step * frame.width() + x * step) * 4) as usize..],
                color,
            )
        })
        .collect::<Vec<_>>();
    let mut found = Vec::new();
    let mut line = VecDeque::new();
    for start in 0..open.len() {
        if !std::mem::take(&mut open[start]) {
            continue;
        }
        line.push_back(start as u32);
        let (mut left, mut right, mut top, mut bottom, mut count) = (width, 0, height, 0, 0u32);
        while let Some(at) = line.pop_front() {
            let (x, y) = (at % width, at / width);
            count += 1;
            (left, right) = (left.min(x), right.max(x));
            (top, bottom) = (top.min(y), bottom.max(y));
            let mut next = |on: bool, at: u32| {
                if on && std::mem::take(&mut open[at as usize]) {
                    line.push_back(at);
                }
            };
            next(x > 0, at.wrapping_sub(1));
            next(x + 1 < width, at + 1);
            next(y > 0, at.wrapping_sub(width));
            next(y + 1 < height, at + width);
        }
        if count >= 3 {
            found.push(Spot {
                x: (left + right + 1) as f32 / 2.0 / width as f32,
                y: (top + bottom + 1) as f32 / 2.0 / height as f32,
                share: count as f32 / (width * height) as f32,
            });
        }
    }
    found
}

/// What the model means, from the picture that it saw.
pub fn mark(picture: &RgbaImage, x: f32, y: f32) -> Option<Mark> {
    let (width, height) = picture.dimensions();
    let at = |v: f32, size: u32| ((v * size as f32) as u32).clamp(1, size.saturating_sub(2).max(1));
    if width < 16 || height < 16 {
        return None;
    }
    let (cx, cy) = (at(x, width), at(y, height));
    let mut color = [0i16; 3];
    for (px, py) in (cy - 1..=cy + 1).flat_map(|py| (cx - 1..=cx + 1).map(move |px| (px, py))) {
        for (sum, part) in color.iter_mut().zip(picture.get_pixel(px, py).0) {
            *sum += i16::from(part);
        }
    }
    let color = color.map(|sum| sum / 9);
    let near = patches(picture, color, 2)
        .into_iter()
        .filter(|spot| spot.share <= LARGEST)
        .min_by(|a, b| away(a, x, y).total_cmp(&away(b, x, y)))
        .filter(|spot| away(spot, x, y) < 0.06)?;
    Some(Mark {
        color,
        share: near.share,
    })
}

fn away(spot: &Spot, x: f32, y: f32) -> f32 {
    (spot.x - x).hypot(spot.y - y)
}

/// The part of the screen where it must still be a moment after it was at x, y.
pub fn around(whole: Rect, mark: Mark, x: f32, y: f32) -> Rect {
    let (width, height) = (whole.width as f32, whole.height as f32);
    let size = (mark.share * width * height).sqrt();
    let reach = (size * 1.5 + 60.0).min(width / 2.0).min(height / 2.0);
    let left = (x * width - reach).clamp(0.0, width - 2.0 * reach);
    let top = (y * height - reach).clamp(0.0, height - 2.0 * reach);
    Rect {
        x: whole.x + left as i32,
        y: whole.y + top as i32,
        width: (2.0 * reach) as u32,
        height: (2.0 * reach) as u32,
    }
}

/// The same thing on the screen as it is now. Of several alike the nearest one.
/// `frame` shows `area`, which is all of the screen or a part of it.
pub fn find(
    frame: &RgbaImage,
    area: Rect,
    whole: Rect,
    mark: Mark,
    x: f32,
    y: f32,
) -> Option<Spot> {
    let (width, height) = (whole.width as f32, whole.height as f32);
    let part = (area.width as f32 / width, area.height as f32 / height);
    let corner = (
        (area.x - whole.x) as f32 / width,
        (area.y - whole.y) as f32 / height,
    );
    let coarse = area == whole && whole.width > 400;
    let found = patches(frame, mark.color, if coarse { GRID } else { 1 })
        .into_iter()
        .map(|spot| Spot {
            x: corner.0 + spot.x * part.0,
            y: corner.1 + spot.y * part.1,
            share: spot.share * part.0 * part.1,
        })
        .filter(|spot| (0.4..=2.2).contains(&(spot.share / mark.share)))
        .min_by(|a, b| away(a, x, y).total_cmp(&away(b, x, y)))?;
    if !coarse {
        return Some(found);
    }
    // Exactly where, or what stands still would seem to move by a few pixels.
    let near = around(whole, mark, found.x, found.y);
    let (left, top) = ((near.x - whole.x) as u32, (near.y - whole.y) as u32);
    let part = image::imageops::crop_imm(frame, left, top, near.width, near.height).to_image();
    find(&part, near, whole, mark, found.x, found.y).or(Some(found))
}

/// Where it goes, from the places where it was seen.
#[derive(Default)]
pub struct Course {
    last: Option<(Spot, f32)>,
    speed: Option<(f32, f32)>,
}

impl Course {
    /// `at`: seconds. Returns whether it is known now where it will be.
    pub fn saw(&mut self, spot: Spot, at: f32) -> bool {
        let before = self.last.replace((spot, at));
        self.speed = before.and_then(|(old, then)| {
            let time = (at - then).max(0.001);
            // It cannot cross a third of the screen between two looks: it was hit and is elsewhere.
            (away(&old, spot.x, spot.y) < 0.12)
                .then(|| ((spot.x - old.x) / time, (spot.y - old.y) / time))
        });
        self.speed.is_some()
    }

    /// It was seen a moment ago.
    pub fn known(&self) -> bool {
        self.last.is_some()
    }

    pub fn moves(&self) -> bool {
        self.speed.is_some_and(|(x, y)| x.hypot(y) > 0.02)
    }

    /// Its place so many seconds after it was seen last.
    pub fn ahead(&self, seconds: f32) -> Option<(f32, f32)> {
        let ((spot, _), (x, y)) = (self.last?, self.speed?);
        Some((
            (spot.x + x * seconds).clamp(0.0, 1.0),
            (spot.y + y * seconds).clamp(0.0, 1.0),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    fn screen(things: &[(u32, u32, u32, [u8; 3])]) -> RgbaImage {
        let mut image = RgbaImage::from_pixel(800, 500, Rgba([255, 255, 255, 255]));
        for &(left, top, size, [r, g, b]) in things {
            for (x, y) in (top..top + size).flat_map(|y| (left..left + size).map(move |x| (x, y))) {
                image.put_pixel(x, y, Rgba([r, g, b, 255]));
            }
        }
        image
    }

    #[test]
    fn finds_the_same_thing_somewhere_else_and_not_another_one() {
        let before = screen(&[(100, 100, 40, [230, 50, 50]), (400, 100, 40, [50, 50, 230])]);
        let mark = mark(&before, 120.0 / 800.0, 120.0 / 500.0).unwrap();
        // a small dot of the same colour, and the blue one, are something else
        let after = screen(&[
            (600, 300, 40, [230, 50, 50]),
            (110, 110, 8, [230, 50, 50]),
            (400, 100, 40, [50, 50, 230]),
        ]);
        let all = Rect {
            x: 0,
            y: 0,
            width: 800,
            height: 500,
        };
        let spot = find(&after, all, all, mark, 0.15, 0.24).unwrap();
        assert!(away(&spot, 620.0 / 800.0, 320.0 / 500.0) < 0.01, "{spot:?}");
        assert!(find(&screen(&[]), all, all, mark, 0.5, 0.5).is_none());
        // the same place, found in a part of the screen
        let part = around(all, mark, spot.x, spot.y);
        let cut = image::imageops::crop_imm(
            &after,
            part.x as u32,
            part.y as u32,
            part.width,
            part.height,
        );
        let again = find(&cut.to_image(), part, all, mark, spot.x, spot.y).unwrap();
        assert!(away(&again, spot.x, spot.y) < 0.005, "{again:?} {spot:?}");
    }

    #[test]
    fn a_background_is_not_a_thing() {
        assert!(mark(&screen(&[(100, 100, 40, [230, 50, 50])]), 0.8, 0.8).is_none());
    }

    #[test]
    fn aims_ahead_and_forgets_a_jump() {
        let spot = |x| Spot {
            x,
            y: 0.5,
            share: 0.01,
        };
        let mut course = Course::default();
        assert!(!course.saw(spot(0.1), 1.0));
        assert!(course.saw(spot(0.12), 1.1));
        let (x, y) = course.ahead(0.1).unwrap();
        assert!((x - 0.14).abs() < 0.001 && y == 0.5 && course.moves());
        assert!(
            !course.saw(spot(0.8), 1.2),
            "it was hit and is somewhere else"
        );
        assert!(course.ahead(0.1).is_none());
        assert!(course.saw(spot(0.8), 1.3) && !course.moves());
    }
}
