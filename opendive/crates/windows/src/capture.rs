//! Pictures of the screen. The graphics card says by itself when something was drawn and where, so nothing is compared or
//! copied that did not change. Where that is not possible, such as over a remote session, Windows' older way is used.
use opendive_protocol::Rect;
use windows::core::Interface;
use windows::Win32::{Foundation::*, Graphics::{Direct3D::*, Direct3D11::*, Dxgi::{Common::*, *}, Gdi::*}};

pub struct Shot { pub area: Rect, /** four bytes for each pixel: blue, green, red, nothing */ pub data: Vec<u8> }
impl Shot {
    pub fn shrink(&self, max: u32) -> Shot {
        let (w, h) = (self.area.w as u32, self.area.h as u32);
        let k = w.max(h).div_ceil(max.max(1)).max(1);
        if k == 1 { return Shot { area: self.area, data: self.data.clone() }; }
        let (nw, nh) = (w / k, h / k);
        let mut data = Vec::with_capacity((nw * nh * 4) as usize);
        for y in 0..nh { for x in 0..nw {
            let mut sum = [0u32; 3];
            for dy in 0..k { for dx in 0..k { let i = (((y * k + dy) * w + x * k + dx) * 4) as usize; for c in 0..3 { sum[c] += self.data[i + c] as u32; } } }
            data.extend(sum.map(|s| (s / (k * k)) as u8)); data.push(255);
        } }
        Shot { area: Rect { w: nw as i32, h: nh as i32, ..self.area }, data }
    }
    pub fn bmp(&self) -> Vec<u8> {
        let mut b = Vec::with_capacity(self.data.len() + 54);
        b.extend(b"BM"); b.extend((self.data.len() as u32 + 54).to_le_bytes()); b.extend([0; 4]); b.extend(54u32.to_le_bytes());
        b.extend(40u32.to_le_bytes()); b.extend(self.area.w.to_le_bytes()); b.extend((-self.area.h).to_le_bytes()); b.extend(1u16.to_le_bytes()); b.extend(32u16.to_le_bytes()); b.extend([0; 24]);
        b.extend(&self.data);
        b
    }
}
struct Fast { device: ID3D11Device, context: ID3D11DeviceContext, copy: IDXGIOutputDuplication, screen: Rect, last: Option<ID3D11Texture2D> }
#[derive(Default)]
pub struct Camera { fast: Option<Fast>, tried: bool }
impl Camera {
    pub fn new() -> Self { let mut c = Camera::default(); c.connect(None); c }
    pub fn is_fast(&self) -> bool { self.fast.is_some() }
    fn connect(&mut self, at: Option<Rect>) { self.tried = true; self.fast = unsafe { fast(at) }.ok(); }
    /// Waits until something was drawn on the screen and says where. None when nothing was in this time.
    pub fn next(&mut self, ms: u32) -> Option<Vec<Rect>> {
        let f = self.fast.as_mut()?;
        unsafe {
            let (mut info, mut res) = (DXGI_OUTDUPL_FRAME_INFO::default(), None);
            if let Err(e) = f.copy.AcquireNextFrame(ms, &mut info, &mut res) { if e.code() != DXGI_ERROR_WAIT_TIMEOUT { self.connect(None); } return None; }
            let mut rects = vec![];
            if info.LastPresentTime != 0 {
                let mut need = info.TotalMetadataBufferSize;
                let mut buf = vec![RECT::default(); (need as usize).div_ceil(size_of::<RECT>())];
                if need > 0 && f.copy.GetFrameDirtyRects(need, buf.as_mut_ptr(), &mut need).is_ok() { rects = buf[..need as usize / size_of::<RECT>()].iter().map(|r| Rect { x: r.left + f.screen.x, y: r.top + f.screen.y, w: r.right - r.left, h: r.bottom - r.top }).collect(); }
                if let Some(t) = res.and_then(|r| r.cast::<ID3D11Texture2D>().ok()) {
                    if f.last.is_none() { let mut d = D3D11_TEXTURE2D_DESC::default(); t.GetDesc(&mut d); d.MiscFlags = 0; d.BindFlags = 0; let _ = f.device.CreateTexture2D(&d, None, Some(&mut f.last)); }
                    if let Some(l) = &f.last { f.context.CopyResource(l, &t); }
                }
            }
            let _ = f.copy.ReleaseFrame();
            Some(rects)
        }
    }
    pub fn shot(&mut self, area: Rect) -> Option<Shot> {
        if area.is_empty() || area.w > 16384 || area.h > 16384 { return None; }
        let (x, y) = area.center();
        if self.fast.as_ref().is_some_and(|f| !f.screen.contains(x, y)) { self.connect(Some(area)); }
        while self.next(0).is_some() {}
        self.crop(area).or_else(|| unsafe { slow(area) })
    }
    /// From the last picture, without waiting for a new one.
    pub fn crop(&self, area: Rect) -> Option<Shot> {
        let f = self.fast.as_ref()?;
        let last = f.last.as_ref()?;
        let (l, t) = (area.x - f.screen.x, area.y - f.screen.y);
        if l < 0 || t < 0 || l + area.w > f.screen.w || t + area.h > f.screen.h { return None; }
        unsafe {
            let mut d = D3D11_TEXTURE2D_DESC::default();
            last.GetDesc(&mut d);
            if d.Format != DXGI_FORMAT_B8G8R8A8_UNORM { return None; }
            (d.Width, d.Height, d.Usage, d.BindFlags, d.CPUAccessFlags, d.MiscFlags) = (area.w as u32, area.h as u32, D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ.0 as u32, 0);
            let mut out = None;
            f.device.CreateTexture2D(&d, None, Some(&mut out)).ok()?;
            let out = out?;
            let from = D3D11_BOX { left: l as u32, top: t as u32, front: 0, right: (l + area.w) as u32, bottom: (t + area.h) as u32, back: 1 };
            f.context.CopySubresourceRegion(&out, 0, 0, 0, 0, last, 0, Some(&from));
            let mut m = D3D11_MAPPED_SUBRESOURCE::default();
            f.context.Map(&out, 0, D3D11_MAP_READ, 0, Some(&mut m)).ok()?;
            let row = area.w as usize * 4;
            let mut data = Vec::with_capacity(row * area.h as usize);
            for y in 0..area.h as usize { data.extend_from_slice(std::slice::from_raw_parts((m.pData as *const u8).add(y * m.RowPitch as usize), row)); }
            f.context.Unmap(&out, 0);
            Some(Shot { area, data })
        }
    }
}
unsafe fn fast(at: Option<Rect>) -> windows::core::Result<Fast> {
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        let (x, y) = at.map(|r| r.center()).unwrap_or((1, 1));
        let mut i = 0;
        while let Ok(card) = factory.EnumAdapters1(i) {
            i += 1;
            let mut o = 0;
            while let Ok(out) = card.EnumOutputs(o) {
                o += 1;
                let d = out.GetDesc()?;
                let r = d.DesktopCoordinates;
                let screen = Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top };
                if !screen.contains(x, y) || d.Rotation.0 > 1 { continue; }
                let (mut device, mut context) = (None, None);
                D3D11CreateDevice(&card.cast::<IDXGIAdapter>()?, D3D_DRIVER_TYPE_UNKNOWN, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))?;
                let (Some(device), Some(context)) = (device, context) else { continue };
                let copy = out.cast::<IDXGIOutput1>()?.DuplicateOutput(&device)?;
                return Ok(Fast { device, context, copy, screen, last: None });
            }
        }
        Err(windows::core::Error::from(E_FAIL))
    }
}
pub unsafe fn slow(a: Rect) -> Option<Shot> {
    unsafe {
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: 40, biWidth: a.w, biHeight: -a.h, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
        let mut bits = std::ptr::null_mut();
        let bmp = CreateDIBSection(Some(screen), &info, DIB_RGB_COLORS, &mut bits, None, 0);
        let shot = bmp.ok().and_then(|bmp| {
            let old = SelectObject(mem, bmp.into());
            let ok = BitBlt(mem, 0, 0, a.w, a.h, Some(screen), a.x, a.y, SRCCOPY).is_ok();
            let _ = GdiFlush();
            let data = ok.then(|| std::slice::from_raw_parts(bits as *const u8, (a.w * a.h * 4) as usize).to_vec());
            SelectObject(mem, old);
            let _ = DeleteObject(bmp.into());
            data.map(|data| Shot { area: a, data })
        });
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        shot
    }
}
