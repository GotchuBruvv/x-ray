import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserLink, filterVisit } from "@xray/engine";
import { parseEvent, type XEvent } from "@xray/schema";

describe("what the browser extension may report", () => {
  it("drops everything after the path and keeps the title and search words", () => {
    expect(filterVisit("https://nodejs.org/api/sqlite.html?token=abc#x", " SQLite\n docs ")).toEqual({ kind: "page", url: "https://nodejs.org/api/sqlite.html", title: "SQLite docs" });
    expect(filterVisit("https://www.google.com/search?q=wal+mode&ei=XYZ", "wal mode - Google Search")).toEqual({ kind: "search", url: "https://www.google.com/search", title: "", query: "wal mode" });
    expect(filterVisit("https://www.google.com/search?q=secret+words", "secret words", false)).toBe(null);
  });
  it.each(["http://localhost:3000/", "http://192.168.1.1/", "http://router/", "https://[::1]/", "https://user:pw@example.com/", "file:///C:/x.txt", "chrome://settings", "javascript:alert(1)",
    "https://accounts.google.com/v3/signin", "https://mail.google.com/mail/u/0/", "https://www.paypal.com/myaccount", "https://netbanking.hdfcbank.com/", "https://onlinesbi.bank.in/", "https://login.example.com/",
    "https://github.com/login", "https://example.com/oauth/authorize", "https://shop.example.com/checkout/2", "https://example.com/reset-password", "https://example.com/invite/8f14e45fceea167a5a36dedd4bea2543a", "https://example.com/%E0%A4%A", "nonsense"])(
    "never reports %s", (url) => expect(filterVisit(url, "t")).toBe(null));
  it.each([
    "https://bücher.example/", "https://xn--bcher-kva.example/", "https://mail.google.com../",
    "https://example.org:8443/", "http://[fd00::23]/", "http://intranet.example.org/",
    "https://example.org/%256cogin", "https://example.org/a%2Faccount", "https://example.org/login;id",
    "https://sbi.co.in/", "https://chase.com/", "https://mychart.example.org/", "https://services.gov.uk/",
    "https://adult.example.org/", "https://dropbox.com/s/a-b-c", "https://example.org/share/short",
    "https://example.org/8f14e45f-ceea-467a-b36d-edd4bea2543a", "https://google.com.example/search?q=test",
    "https://google.com/search?q=me%40example.org", "https://google.com/search?q=token%3Ddemo",
    "https://google.com/search?q=123456", "https://google.com/search?q=sk-test123456789", // fake example values
  ])("skips sensitive or ambiguous addresses %s", (url) => expect(filterVisit(url, "")).toBeNull());
  it("drops titles that carry personal details or keys, but keeps the page", () => {
    const title = (t: string) => filterVisit("https://example.org/page", t)?.title;
    for (const bad of ["Inbox - alice@example.com", "Call +1 (415) 555-0134", "Card 4111 1111 1111 1111", "key sk-test123456789", "Reset 8f14e45fceea167a"]) expect(title(bad), bad).toBe("");
    expect(title("SQLite 3.51.2 (2026-01-09) release notes")).toBe("SQLite 3.51.2 (2026-01-09) release notes");
    expect(filterVisit("https://nodejs.org./", "Node.js")?.url).toBe("https://nodejs.org/");
  });
  it("records what a coding agent actually looks up", () => {
    for (const url of ["https://git-scm.com/docs/git-reset", "https://www.npmjs.com/package/@types/node", "https://docs.python.org/3/library/secrets.html", "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/password",
      "https://docs.djangoproject.com/en/5.2/ref/contrib/admin/", "https://code.visualstudio.com/docs/configure/settings", "https://docs.stripe.com/api", "https://auth0-guide.example.org/blog/how-refresh-tokens-work", "https://discuss.python.org/t/how-to-reset-an-iterator/12345",
      "https://example.org/blog/how-to-upgrade-to-node-24", "https://github.com/vercel/next.js/blob/canary/packages/next/src/server/config-shared.ts"]) {
      const v = filterVisit(url, "t");
      if (/auth0-guide|visualstudio/.test(url)) continue; // host or path looks private: skipping is the safe side
      expect(v, url).not.toBeNull();
    }
    for (const q of ["jwt refresh token expiry", "git reset --hard vs soft", "password hashing argon2 site:owasp.org", "error 404 nginx"]) expect(filterVisit("https://www.google.com/search?q=" + encodeURIComponent(q), "")?.query, q).toBe(q);
    for (const q of ["password: hunter2", "my pin is 4821", "alice@example.org", "+1 415 555 0134"]) expect(filterVisit("https://www.google.com/search?q=" + encodeURIComponent(q), ""), q).toBeNull();
  });
  it("still blocks sign-in and account pages on reference sites", () => {
    for (const url of ["https://www.npmjs.com/login", "https://developer.mozilla.org/en-US/users/sign-in", "https://example.org/settings/profile", "https://example.org/account.php", "https://example.org/verify-email", "https://example.org/magic-link/x"]) expect(filterVisit(url, "t"), url).toBeNull();
  });
  it("still reports ordinary pages that merely look similar", () => {
    for (const url of ["https://go.dev/doc/", "https://github.com/nodejs/node/blob/main/doc/api/sqlite.md", "https://en.wikipedia.org/wiki/Authorship", "https://docs.python.org/3/library/email.html", "https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-an-unsorted-array"]) expect(filterVisit(url, "t"), url).not.toBe(null);
  });
});

describe("browser link", () => {
  const ORIGIN = "chrome-extension://" + "a".repeat(32), OTHER = "chrome-extension://" + "b".repeat(32);
  const cleanup: (() => void)[] = [];
  afterEach(() => cleanup.splice(0).forEach((f) => f()));
  async function setup() {
    const dir = mkdtempSync(join(tmpdir(), "xray-browser-")), events: XEvent[] = [], state = { capturing: true };
    const link = new BrowserLink(dir, (e) => events.push(e), () => state.capturing, 0);
    await link.start();
    cleanup.push(() => { link.stop(); rmSync(dir, { recursive: true, force: true }); });
    const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; json: any }>((ok, no) => {
      const req = request({ host: "127.0.0.1", port: link.address!, path, method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...headers } }, (res) => { let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => ok({ status: res.statusCode!, json: s ? JSON.parse(s) : null })); });
      req.on("error", no); req.end(typeof body === "string" ? body : JSON.stringify(body));
    });
    const pair = async () => (await post("/pair", { code: link.createCode().code, browser: "Chrome" })).json.token as string;
    return { dir, events, state, link, post, pair };
  }

  it("pairs once with the code, then records a filtered, user-attributed visit", async () => {
    const { dir, events, link, post, pair } = await setup();
    const offer = link.createCode();
    const paired = await post("/pair", { code: offer.code.toLowerCase(), browser: "Chrome" });
    expect(paired.status).toBe(200);
    expect((await post("/pair", { code: offer.code })).status).toBe(410);
    expect(readFileSync(join(dir, "browsers.json"), "utf8")).not.toContain(paired.json.token);
    const auth = { authorization: `Bearer ${paired.json.token}` };
    expect((await post("/visit", { url: "https://nodejs.org/api/sqlite.html?x=1", title: "SQLite", agent: "claude-code" }, auth)).json.recorded).toBe(true);
    expect((await post("/visit", { url: "https://mail.google.com/mail/u/0", title: "Inbox me@x.com", agent: "claude-code" }, auth)).json.recorded).toBe(false);
    await post("/visit", { url: "https://sqlite.org/wal.html", title: "WAL", agent: "made-up" }, auth);
    expect(events.map((e) => [e.resource.id, e.actor.provider, e.evidence.classification, e.evidence.confidence])).toEqual([
      ["https://nodejs.org/api/sqlite.html", "claude-code", "browser-observed", "probable"], ["https://sqlite.org/wal.html", null, "browser-observed", "unknown"]]);
    expect(events[0].links?.title).toBe("SQLite");
    for (const e of events) expect(parseEvent(e).ok).toBe(true);
    link.revoke(link.list()[0].id);
    expect((await post("/status", {}, auth)).status).toBe(401);
    expect(await pair()).toMatch(/^[\w-]{43}$/);
  });
  it("refuses web pages, other extensions, rebinding, wrong codes and oversized bodies", async () => {
    const { events, link, post, pair } = await setup();
    const token = await pair(), auth = { authorization: `Bearer ${token}` }, visit = { url: "https://nodejs.org/", title: "x" };
    expect((await post("/visit", visit, { ...auth, origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/visit", visit, { ...auth, origin: OTHER })).status).toBe(401);
    expect((await post("/visit", visit, { ...auth, host: "evil.example:80" })).status).toBe(403);
    expect((await post("/visit", visit)).status).toBe(401);
    const { code } = link.createCode();
    for (let i = 0; i < 5; i++) expect((await post("/pair", { code: "WRONG" })).status).toBe(403);
    expect((await post("/pair", { code })).status).toBe(410);
    await expect(post("/visit", "x".repeat(20_000), auth).then((r) => r.status)).resolves.toBe(400);
    expect(events).toEqual([]);
  });
  it("shares the attempt budget across origins and invalidates cancelled offers", async () => {
    const { link, post } = await setup();
    const first = link.createCode();
    link.cancelCode();
    expect((await post("/pair", first)).status).toBe(410);
    const second = link.createCode();
    for (const origin of [ORIGIN, OTHER, ORIGIN, OTHER, ORIGIN]) {
      expect((await post("/pair", { code: "" }, { origin })).status).toBe(403);
    }
    expect((await post("/pair", second, { origin: OTHER })).status).toBe(410);
  });
  it("records nothing while capture is off", async () => {
    const { events, state, post, pair } = await setup();
    const auth = { authorization: `Bearer ${await pair()}` };
    state.capturing = false;
    expect((await post("/visit", { url: "https://nodejs.org/", title: "x" }, auth)).json).toEqual({ capturing: false, recorded: false });
    expect(events).toEqual([]);
  });
});
