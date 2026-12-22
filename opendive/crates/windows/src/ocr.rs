//! Text in pictures, with the reader that Windows brings along. It runs on this computer and needs no download.
use crate::capture::Shot;
use opendive_protocol::*;
use windows::{Graphics::Imaging::*, Media::Ocr::OcrEngine, Storage::Streams::DataWriter};

pub struct Reader(OcrEngine);
impl Reader {
    pub fn new() -> Option<Self> { OcrEngine::TryCreateFromUserProfileLanguages().ok().map(Reader) }
    pub fn read(&self, shot: &Shot) -> Vec<Node> { self.try_read(shot).unwrap_or_default() }
    fn try_read(&self, shot: &Shot) -> windows::core::Result<Vec<Node>> {
        let (w, h) = (shot.area.w as usize, shot.area.h as usize);
        // Small text is read far better at twice the size; a large picture is taken as it is.
        let k = if w * h < 700_000 { 2 } else { 1 };
        let gray: Vec<u8> = shot.data.chunks_exact(4).map(|p| ((p[0] as u32 * 29 + p[1] as u32 * 150 + p[2] as u32 * 77) >> 8) as u8).collect();
        let big: Vec<u8> = if k == 1 { gray } else { (0..h * 2).flat_map(|y| { let row = &gray[(y / 2) * w..(y / 2 + 1) * w]; row.iter().flat_map(|p| [*p, *p]) }).collect() };
        let d = DataWriter::new()?;
        d.WriteBytes(&big)?;
        let bmp = SoftwareBitmap::CreateCopyFromBuffer(&d.DetachBuffer()?, BitmapPixelFormat::Gray8, (w * k) as i32, (h * k) as i32)?;
        let found = self.0.RecognizeAsync(&bmp)?.join()?;
        let mut out = Vec::new();
        for line in found.Lines()? {
            let (mut l, mut t, mut r, mut b) = (f32::MAX, f32::MAX, 0f32, 0f32);
            for word in line.Words()? { let q = word.BoundingRect()?; l = l.min(q.X); t = t.min(q.Y); r = r.max(q.X + q.Width); b = b.max(q.Y + q.Height); }
            let f = |v: f32| (v / k as f32) as i32;
            let rect = Rect { x: shot.area.x + f(l), y: shot.area.y + f(t), w: f(r - l), h: f(b - t) };
            out.push(Node { id: 0, key: format!("ocr:{}:{}", rect.x / 8, rect.y / 8), role: Role::Text, name: line.Text()?.to_string(), value: None, on: None, enabled: true, focused: false, secret: false, rect, source: Source::Ocr });
        }
        Ok(out)
    }
}
