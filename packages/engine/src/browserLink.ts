import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeEvent, PROVIDERS, type Provider, type XEvent } from "@xray/schema";
import type { CollectorStatus, Emit } from "./collectors.ts";
import { filterVisit } from "./browserFilter.ts";

/** Fixed so the extension only needs access to this one address. */
export const BROWSER_PORT = 47615;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const PAIR_MS = 120_000, MAX_ATTEMPTS = 5, MAX_BROWSERS = 5, MAX_BODY = 8 * 1024, MAX_PER_MINUTE = 120;
const ORIGIN = /^(chrome-extension:\/\/[a-p]{32}|moz-extension:\/\/[0-9a-f-]{36}|safari-web-extension:\/\/[0-9A-Fa-f-]{36})$/;

export interface PairedBrowser { id: string; name: string; pairedAt: string }
interface Stored extends PairedBrowser { origin: string; tokenHash: string }

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const same = (a: string, b: string) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return timingSafeEqual(x, y); };

/** Receives page visits from a paired browser extension. Loopback only, off until the user turns it on. */
export class BrowserLink {
  status: CollectorStatus = {
    id: "browser", label: "Browser extension", state: "stopped", detail: "Off", events: 0, lastEventAt: null,
    capabilities: ["pages opened in tabs you switch on", "search words on common search engines"],
    limitations: ["Only tabs or tab groups you switch on", "Private windows excluded by extension. Site filtering is approximate.", "Which AI used a tab is what you told the extension"],
  };
  private server: Server | null = null;
  private browsers: Stored[] = [];
  private offer: { code: string; expiresAt: number; attempts: number } | null = null;
  private recent: number[] = [];

  constructor(private dir: string, private emit: Emit, private capturing: () => boolean, private port = BROWSER_PORT) {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.file(), "utf8"));
      if (Array.isArray(raw)) this.browsers = raw.filter((b): b is Stored => !!b && ["id", "name", "pairedAt", "origin", "tokenHash"].every((k) => typeof b[k] === "string") && ORIGIN.test(b.origin)).slice(0, MAX_BROWSERS);
    } catch { /* nothing paired yet */ }
  }

  private file() { return join(this.dir, "browsers.json"); }
  private save() { mkdirSync(this.dir, { recursive: true }); writeFileSync(this.file(), JSON.stringify(this.browsers, null, 2), { mode: 0o600 }); }
  get address() { const a = this.server?.address(); return typeof a === "object" && a ? a.port : null; }
  list(): PairedBrowser[] { return this.browsers.map(({ id, name, pairedAt }) => ({ id, name, pairedAt })); }
  revoke(id: string) { this.browsers = this.browsers.filter((b) => b.id !== id); this.save(); }

  createCode() {
    if (!this.server) throw new Error("Browser link is off");
    if (this.browsers.length >= MAX_BROWSERS) throw new Error("Too many paired browsers");
    const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    this.offer = { code, expiresAt: Date.now() + PAIR_MS, attempts: 0 };
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: this.offer.expiresAt };
  }
  cancelCode() { this.offer = null; }

  async start() {
    if (this.server) return;
    const server = createServer((req, res) => {
      const origin = String(req.headers.origin ?? "");
      const reply = (code: number, body: object = {}) => {
        res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...(ORIGIN.test(origin) ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type", vary: "origin" } : {}) });
        res.end(JSON.stringify(body));
      };
      // Host check stops DNS rebinding; web pages cannot forge an extension Origin.
      if (req.headers.host !== `127.0.0.1:${this.address}` || !ORIGIN.test(origin)) return reply(403);
      if (req.method === "OPTIONS") return reply(204);
      if (req.method !== "POST" || !/^application\/json\b/.test(String(req.headers["content-type"] ?? ""))) return reply(405);
      void this.read(req).then((body) => this.route(req.url ?? "", origin, req, body, reply)).catch(() => reply(400));
    });
    await new Promise<void>((ok, no) => { server.once("error", no); server.listen(this.port, "127.0.0.1", ok); }).catch((e: NodeJS.ErrnoException) => {
      this.status.state = "error";
      this.status.detail = e.code === "EADDRINUSE" ? `Port ${this.port} is in use. If X-RAY is already open, close the other copy first.` : "Could not start the local link";
      throw new Error(this.status.detail);
    });
    server.on("error", () => {});
    this.server = server;
    this.status.state = "running";
    this.status.detail = `Listening on 127.0.0.1:${this.address} (this computer only)`;
  }

  stop() {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    this.offer = null;
    this.status.state = "stopped";
    this.status.detail = "Off";
  }

  private read(req: IncomingMessage) {
    return new Promise<Record<string, unknown>>((ok, no) => {
      const parts: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BODY) { no(new Error("size")); req.resume(); } else parts.push(c); });
      req.on("error", no);
      req.on("end", () => { try { const v = JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"); if (v && typeof v === "object" && !Array.isArray(v)) ok(v); else no(new Error("shape")); } catch (e) { no(e as Error); } });
    });
  }

  private route(path: string, origin: string, req: IncomingMessage, body: Record<string, unknown>, reply: (code: number, body?: object) => void) {
    if (path === "/pair") return this.pair(origin, body, reply);
    const token = /^Bearer ([\w-]{43})$/.exec(String(req.headers.authorization ?? ""))?.[1];
    const browser = token && this.browsers.find((b) => b.origin === origin && same(b.tokenHash, sha(token)));
    if (!browser) return reply(401);
    if (path === "/status") return reply(200, { capturing: this.capturing() });
    if (path !== "/visit") return reply(404);
    const now = Date.now();
    this.recent = this.recent.filter((t) => now - t < 60_000);
    if (this.recent.length >= MAX_PER_MINUTE) return reply(429);
    this.recent.push(now);
    if (!this.capturing()) return reply(200, { capturing: false, recorded: false });
    const event = this.toEvent(body);
    if (event) { this.status.events++; this.status.lastEventAt = event.captured_at; this.emit(event); }
    reply(200, { capturing: true, recorded: !!event });
  }

  private pair(origin: string, body: Record<string, unknown>, reply: (code: number, body?: object) => void) {
    const offer = this.offer;
    if (!offer || Date.now() >= offer.expiresAt) { this.offer = null; return reply(410); }
    const code = typeof body.code === "string" ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    if (!same(code, offer.code)) { if (++offer.attempts >= MAX_ATTEMPTS) this.offer = null; return reply(403, { left: MAX_ATTEMPTS - offer.attempts }); }
    this.offer = null;
    const token = randomBytes(32).toString("base64url");
    const name = typeof body.browser === "string" && /^[\w .-]{1,30}$/.test(body.browser) ? body.browser : "Browser";
    this.browsers = [...this.browsers.filter((b) => b.origin !== origin), { id: randomBytes(8).toString("hex"), name, pairedAt: new Date().toISOString(), origin, tokenHash: sha(token) }];
    this.save();
    reply(200, { token, capturing: this.capturing() });
  }

  /** The extension already filters; filtering again here means the same URL rules apply at ingestion. */
  private toEvent(body: Record<string, unknown>): XEvent | null {
    if (typeof body.url !== "string" || body.url.length > 4000) return null;
    const visit = filterVisit(body.url, typeof body.title === "string" ? body.title.slice(0, 1000) : "", body.searchWords !== false);
    if (!visit) return null;
    const provider = PROVIDERS.includes(body.agent as Provider) && body.agent !== "unknown" ? (body.agent as Provider) : null;
    const search = visit.kind === "search";
    return makeEvent({
      kind: search ? "search.reported" : "web.visit.reported", source: "browser.extension",
      actor: provider ? { provider, session_id: `browser:${provider}` } : {},
      resource: search ? { type: "none", id: visit.query!, display: visit.query! } : { type: "host", id: visit.url, display: visit.url },
      operation: { status: "observed" }, links: { title: visit.title || null },
      evidence: { classification: "browser-observed", confidence: provider ? "probable" : "unknown", reason: provider ? "page opened in a tab you marked as used by this AI" : "page opened in a watched tab with no AI chosen" },
    });
  }
}
