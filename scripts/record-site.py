"""Records the top of the website as a loop for the README (docs/assets/website.gif) and its link picture (apps/web/public/og.png).

Every frame is drawn on its own by a clock that this script moves, so the loop has no jumps however busy the computer is.
Needs Hutch and ffmpeg. Run with the website open somewhere (pnpm --filter ./apps/web dev):
  <hutch folder>/Scripts/python scripts/record-site.py http://127.0.0.1:5173
It uses a browser of its own without a window, so nobody's tabs are touched.
"""
import asyncio, base64, os, pathlib, subprocess, sys, tempfile
from hutch import Pool

ROOT, STEP, INTO = pathlib.Path(__file__).resolve().parent.parent, 70, 35  # ms for each frame; frames into a view where the loop starts
CLOCK = """(() => { let now = performance.now(); const waiting = new Map(); let id = 1e9;
  performance.now = () => now;
  window.requestAnimationFrame = (f) => { waiting.set(++id, f); return id; };
  window.cancelAnimationFrame = (n) => waiting.delete(n);
  window.forward = (ms) => { now += ms; const run = [...waiting.values()]; waiting.clear(); run.forEach((f) => f(now)); return document.querySelector('.hero-show figcaption b').textContent; };
})()"""


async def main(url):
    async with Pool(os.environ.get("HUTCH_BASE_DIR")) as pool:
        name = "xray-site-recorder"
        s = await (pool.get(name, launch=True, headless=True) if name in pool else pool.create(name, headless=True))
        size = lambda w, h, scale=1: s.cdp_send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": scale, "mobile": False})
        async def page(code):  # Hutch's own evaluate runs beside the page, where its clock cannot be replaced
            answer = await s.cdp_send("Runtime.evaluate", {"expression": code, "awaitPromise": True, "returnByValue": True})
            if "exceptionDetails" in answer:
                raise RuntimeError(answer["result"].get("description", "The page failed."))
            return answer["result"].get("value")
        async def picture(path):
            shot = await s.cdp_send("Page.captureScreenshot", {"format": "png"})
            pathlib.Path(path).write_bytes(base64.b64decode(shot["data"]))
        try:
            await s.cdp_send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": "no-preference"}]})
            await size(1280, 790)
            await s.goto(url)
            await s.cdp_send("Emulation.setScrollbarsHidden", {"hidden": True})
            await page("document.fonts.ready.then(() => true)")
            await page(CLOCK)
            await asyncio.sleep(0.5)  # the last real frame hands over to the clock
            with tempfile.TemporaryDirectory() as folder:
                before, starts, since, frames, steps = await page(f"forward({STEP})"), 0, 0, 0, 0
                while starts < 2 or since < INTO:  # one whole round, from the middle of the first view
                    view, steps = await page(f"forward({STEP})"), steps + 1
                    if steps > 3000:
                        raise RuntimeError("The top of the website does not go around.")
                    if view != before and view == "Multi-agent":
                        starts, since = starts + 1, 0
                    before, since = view, since + 1
                    if starts == 2 or (starts == 1 and since > INTO):
                        await picture(f"{folder}/{frames:04}.png")
                        frames += 1
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", f"1000/{STEP}", "-i", f"{folder}/%04d.png", "-vf",
                                "split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", "-loop", "0", str(ROOT / "docs/assets/website.gif")], check=True)
            print(frames, "frames,", (ROOT / "docs/assets/website.gif").stat().st_size // 1024, "KB")
            await size(1500, 788, .8)
            for _ in range(65):  # into the bots, who show best what X-RAY is
                await page(f"forward({STEP})")
            await picture(ROOT / "apps/web/public/og.png")
        finally:
            await pool.close(name)


asyncio.run(main(sys.argv[1]))
