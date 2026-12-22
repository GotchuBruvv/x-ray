
import { existsSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { ScreenRequest } from "../packages/remote/src/screen";
import { PAGE_RULES, VIEWER_RULES } from "../packages/remote/src/index";
import { Bridge, base64, validPath } from "../apps/mobile/remote-desktop/bridge";
import { message } from "../apps/mobile/remote-desktop/messages";
import { rewrite, viewerDocument } from "../apps/mobile/remote-desktop/document";

function fixture() {
  const sent: ScreenRequest[] = [];
  const bridge = new Bridge(request => sent.push(request));
  function id(index = 0) {
    const request = sent[index];
    if (request.do !== "get" && request.do !== "post") throw Error("Expected file request");
    return request.id;
  }
  function part(key: string, part = 0, last = true, data = "YQ==") {
    bridge.receive({ t: "screen", is: "file", id: key, status: 200, type: "text/plain", part, last, data });
  }
  return { bridge, sent, part, id };
}

it("opens six requests and joins interleaved replies in order", async () => {
  const { bridge, sent, part, id } = fixture();
  const files = Array.from({ length: 7 }, () => bridge.get("viewer"));
  expect(sent).toHaveLength(6);
  expect(id()).toMatch(/^[\w-]{22}$/);
  part("wrong");
  part(id(), 0, false);
  expect(sent).toHaveLength(6);
  part(id(1));
  expect(sent).toHaveLength(7);
  part(id(), 1, true, "Yg==");
  for (let i = 2; i < 7; i++) part(id(i));
  expect((await Promise.all(files))[0].bytes).toEqual(Uint8Array.of(97, 98));
});

it("drops stale replies and rejects missing or duplicate parts", async () => {
  const old = fixture(), current = fixture();
  const first = old.bridge.get("viewer");
  old.bridge.dispose();
  await expect(first).rejects.toThrow();
  const next = current.bridge.get("viewer");
  current.part(old.id());
  old.part(current.id());
  current.part(current.id(), 1);
  await expect(next).rejects.toThrow();
  const duplicate = current.bridge.get("viewer");
  current.part(current.id(1), 0, false);
  current.part(current.id(1));
  await expect(duplicate).rejects.toThrow();
});

it("limits post, part, file and aggregate bytes", async () => {
  const { bridge, id, part } = fixture();
  const bytes = (size: number) => base64(new Uint8Array(size));
  await expect(bridge.post("viewer-state", "text/plain", bytes(65537))).rejects.toThrow();
  const post = bridge.post("viewer-state", "text/plain", bytes(65536));
  part(id(), 0, true, bytes(98305));
  await expect(post).rejects.toThrow();
  const chunk = bytes(98304);
  for (let i = 1; i <= 3; i++) {
    const file = bridge.get("moonlight/test.js");
    for (let j = 0; j < 42; j++) part(id(i), j, false, chunk);
    part(id(i), 42, true, bytes(65536));
    expect((await file).bytes.length).toBe(4194304);
  }
  const extra = bridge.get("viewer");
  part(id(4));
  expect((await extra).bytes.length).toBe(1); // finished files do not count any more
  const many = fixture(), files = [0, 1, 2, 3].map(() => many.bridge.get("viewer"));
  for (let j = 0; j < 32; j++) for (let i = 0; i < 4; i++) many.part(many.id(i), j, false, chunk);
  many.part(many.id(0), 32, true, chunk);
  await expect(files[0]).rejects.toThrow();
  many.bridge.dispose();
  await Promise.allSettled(files);
  const other = fixture();
  const tooBig = other.bridge.get("viewer");
  for (let i = 0; i < 43; i++) other.part(other.id(), i, i === 42, chunk);
  await expect(tooBig).rejects.toThrow();
}, 20000);

it("expires requests after a minute", async () => {
  vi.useFakeTimers();
  try {
    const { bridge } = fixture();
    const expired = expect(bridge.get("viewer")).rejects.toThrow("timed out");
    vi.advanceTimersByTime(60000);
    await expired;
  } finally { vi.useRealTimers(); }
});

it("permits only session paths and one bounded signalling socket", () => {
  for (const p of ["authorize", "/viewer", "moonlight/../a", "moonlight/a//b", "moonlight/a\\b", "moonlight/%20",
    "https://a", "moonlight/a?" + "a".repeat(501)]) expect(validPath(p)).toBe(false);
  expect(validPath("moonlight/stream.html?hostId=1&appId=2")).toBe(true);
  const { bridge, sent } = fixture();
  bridge.signal("open");
  bridge.signal("open");
  bridge.receive({ t: "screen", is: "open" });
  bridge.signal("bytes", base64(new Uint8Array(131072)));
  bridge.signal("text", "é".repeat(65537));
  expect(sent.map(m => m.do)).toEqual(["open", "bytes", "close"]);
});

it("requires both the exact frame and token", () => {
  const frame = {}, raw = JSON.stringify({ token: "abc", kind: "open" });
  expect(message({}, frame, "abc", raw)).toBeUndefined();
  expect(message(null, null, "abc", raw)).toBeUndefined();
  expect(message(frame, frame, "bad", raw)).toBeUndefined();
  expect(message(frame, frame, "abc", raw)?.kind).toBe("open");
});

it("rewrites static and dynamic edges while leaving codecs lazy", () => {
  const deps: string[] = [];
  const code = rewrite("a/b.js", 'import "./c.js"; import("../d.js"); import("../libopus/libopus.js")', d => deps.push(d));
  expect(deps).toEqual(["a/c.js", "d.js"]);
  expect(code).toContain('import("xr/d.js")');
  expect(code).toContain('xrLazy("libopus/libopus.js")');
});

const folder = process.env.MOONLIGHT_STATIC || "D:/GotchuBruvv/openbot/build/remote-desktop-runtime/win32/x64/static";
it.skipIf(!existsSync(folder + "/stream.html"))("loads the real cyclic Moonlight graph once, with CSS assets", async () => {
  const paths = new Set<string>();
  const html = await viewerDocument({ get: async path => {
    expect(validPath(path)).toBe(true);
    const name = path.split("?")[0].slice(10);
    expect(paths.has(path)).toBe(false);
    paths.add(path);
    const bytes = path === "viewer" ? Buffer.from("/v1/remote-screen/sessions/local/moonlight/stream.html?hostId=1&appId=2")
      : name === "config.js" ? Buffer.from("export default {}") : readFileSync(folder + "/" + name);
    return { status: 200, type: name.endsWith(".svg") ? "image/svg+xml" : "text/plain", bytes };
  } }, "test", "fast", "direct");
  expect(html).toContain("xr/stream/video/pipeline.js");
  expect(html).toContain("xr/stream/pipeline/index.js");
  expect(html).toContain("data:image/svg+xml;base64,");
  expect(html).toContain("connect-src 'none'");
  expect([...paths].some(p => /libopus|libopenh264|worker\.js|\.wasm/.test(p))).toBe(false);
});

it("lets only the viewer's page without an origin run inline scripts, here and on the website", () => {
  const rule = (source: string) => JSON.parse(readFileSync("vercel.json", "utf8")).headers.find((h: { source: string }) => h.source === source).headers.find((h: { key: string }) => h.key === "Content-Security-Policy").value;
  expect(rule("/phone/viewer.html")).toBe(VIEWER_RULES);
  expect(VIEWER_RULES).toMatch(/^sandbox allow-scripts allow-pointer-lock; default-src 'none'/);
  for (const page of [PAGE_RULES, rule("/phone/(.*)")]) expect(page).toMatch(/script-src 'self';/);
});
