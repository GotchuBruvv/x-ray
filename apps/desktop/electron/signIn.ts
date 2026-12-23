import { spawn, type ChildProcess } from "node:child_process";
import { createDecipheriv, createECDH, randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Service } from "@xray/engine";
import { findProgram } from "./terminals.ts";
import type { Browser } from "./hutchClient.ts";
import { MAIL_LIST, MAIL_URL, PROBE, newestCode, type Probe } from "./setupSteps.ts";

/** Signing in the way each service's own command line does it: it gives a code, the person's browser approves it, and the
 *  account is there. X-RAY starts the sign-in, presses the buttons in the browser window of the chosen profile, takes a code
 *  that was mailed to that profile, and keeps the account. No model is asked, so it takes seconds. */
export type SignInService = "github" | "vercel" | "supabase";
export const canSignIn = (s: Service): s is SignInService => s === "github" || s === "vercel" || s === "supabase";

export interface SignIn {
  /** the page where it is approved */
  url: string;
  /** what that page has to show or be given; empty when the page itself makes the code */
  code: string;
  /** the account's token, or the folder that the service's program keeps its sign-in in */
  done: Promise<{ token: string } | { folder: string }>;
  /** Supabase shows the code on its page, and it is needed here */
  give?: (code: string) => void;
  /** ends when its program has ended, so that nothing is written into its folder any more */
  stop: () => void | Promise<void>;
}
/** Whatever is left of a sign-in on the disk. A file that is still open is tried again. */
function wipe(folder: string) { try { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { setTimeout(() => { try { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch { /* the system keeps it open */ } }, 10_000).unref(); } }
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
const quiet = "cmd /c rem"; // the program must not open the usual browser: that is the wrong profile

/** What a service's program says while it waits. */
export function readCode(service: "github" | "vercel", said: string): { url: string; code: string } | null {
  const text = plain(said);
  if (service === "github") {
    const code = /one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text)?.[1], url = /https:\/\/github\.com\/login\/device\b/.exec(text)?.[0];
    return code && url ? { code, url } : null;
  }
  const found = /https:\/\/vercel\.com\/oauth\/device\?user_code=([A-Z0-9]{4}-[A-Z0-9]{4})(?![A-Z0-9-])/.exec(text);
  return found ? { url: found[0], code: found[1] } : null;
}

type Run = (program: string, args: string[], env: Record<string, string>) => Promise<string>;

/** Starts a sign-in. `folder` is new and belongs to this sign-in alone, so no other account is touched. */
export async function startSignIn(service: SignInService, folder: string, run: Run, signal: AbortSignal, launch: typeof spawn = spawn, ask: typeof fetch = fetch): Promise<SignIn> {
  signal.throwIfAborted();
  if (service === "supabase") return supabase(ask);
  const name = service === "github" ? "gh" : "vercel", cli = findProgram(name);
  if (!cli) throw new Error(service === "github" ? "Install the GitHub CLI first." : "Install the Vercel CLI first.");
  mkdirSync(folder, { recursive: true });
  const env: Record<string, string | undefined> = { ...process.env, BROWSER: quiet, GH_BROWSER: quiet, GH_CONFIG_DIR: folder, GIT_CONFIG_GLOBAL: join(folder, "gitconfig"), NO_COLOR: "1" };
  for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "VERCEL_TOKEN"]) delete env[k];
  const child: ChildProcess = launch(cli.file, [...cli.before, ...(service === "github"
    ? ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--skip-ssh-key", "--insecure-storage", "--scopes", "workflow"]
    : ["login", "--global-config", folder, "--no-color"])], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env });
  let said = "", ended = false;
  const closed = new Promise<void>((r) => { child.once("close", () => r()); child.once("error", () => r()); });
  const stop = () => { if (ended) return; if (process.platform === "win32" && child.pid) spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {}); else child.kill(); };
  child.stdin?.on("error", () => {});
  signal.addEventListener("abort", stop, { once: true });
  return new Promise((ready, fail) => {
    const slow = setTimeout(() => { stop(); fail(new Error("The sign-in did not start. Check the internet connection.")); }, 30_000);
    const done = new Promise<{ token: string } | { folder: string }>((ok, no) => {
      child.once("error", () => no(new Error("The sign-in could not be started.")));
      child.once("close", (code) => {
        ended = true;
        if (code !== 0) return no(new Error("The sign-in was not approved."));
        if (service === "vercel") return ok({ folder });
        void run("gh", ["auth", "token", "--hostname", "github.com"], { GH_CONFIG_DIR: folder, GH_TOKEN: "", GITHUB_TOKEN: "" }).then((t) => {
          wipe(folder); // from here on it is only kept encrypted
          if (/^gh[ou]_\w{20,}$/.test(t.trim())) ok({ token: t.trim() }); else no(new Error("GitHub gave no account."));
        }, no);
      });
    });
    done.catch((e) => { clearTimeout(slow); fail(e); });
    const hear = (b: Buffer) => {
      if (said.length > 20_000) return;
      said += b.toString("utf8");
      const found = readCode(service, said);
      if (found) { clearTimeout(slow); said = "x".repeat(20_001); ready({ ...found, done, stop: async () => { stop(); await Promise.race([closed, new Promise((r) => setTimeout(r, 5000))]); } }); }
    };
    child.stdout?.on("data", hear); child.stderr?.on("data", hear);
  });
}

/** The sign-in of the Supabase command line, spoken directly, because that program can keep only one account on a computer. */
function supabase(ask: typeof fetch): SignIn {
  const keys = createECDH("prime256v1"), session = randomUUID(), end = new AbortController();
  keys.generateKeys();
  let give!: (code: string) => void;
  const refused = new Set<string>();
  const done = new Promise<{ token: string }>((ok, no) => {
    end.signal.addEventListener("abort", () => no(new Error("The sign-in was not approved.")), { once: true });
    give = (code) => {
      if (!/^[0-9a-f]{8}$/i.test(code) || refused.has(code) || refused.size > 5) return;
      refused.add(code); // each one is asked about once
      void ask(`https://api.supabase.com/platform/cli/login/${session}?device_code=${code}`, { signal: AbortSignal.any([end.signal, AbortSignal.timeout(10_000)]) }).then(async (r) => {
        if (!r.ok) return;
        const x = await r.json() as { access_token: string; public_key: string; nonce: string };
        ok({ token: openToken(keys.computeSecret(Buffer.from(x.public_key, "hex")), x.access_token, x.nonce) });
      }).catch(() => { refused.delete(code); /* not reached: it may be asked again */ });
    };
  });
  done.catch(() => {});
  return { url: `https://supabase.com/dashboard/cli/login?session_id=${session}&token_name=${encodeURIComponent(`X-RAY ${new Date().toISOString().slice(0, 10)}`)}&public_key=${keys.getPublicKey("hex", "uncompressed")}`, code: "", done, give, stop: () => end.abort() };
}
export function openToken(secret: Buffer, sealed: string, nonce: string): string {
  const d = createDecipheriv("aes-256-gcm", secret, Buffer.from(nonce, "hex"));
  d.setAuthTag(Buffer.from(sealed.slice(-32), "hex"));
  return Buffer.concat([d.update(Buffer.from(sealed.slice(0, -32), "hex")), d.final()]).toString("utf8");
}

export const SITES: Record<SignInService, { name: string; hosts: string[]; mail: string[]; /** the pages on which something may be pressed */ paths: RegExp }> = {
  github: { name: "GitHub", hosts: ["github.com"], mail: ["github.com"], paths: /^\/(login(\/|$)|sessions?\/|settings\/two_factor)/ },
  vercel: { name: "Vercel", hosts: ["vercel.com"], mail: ["vercel.com"], paths: /^\/(oauth\/|login|signin|sso)/ },
  supabase: { name: "Supabase", hosts: ["supabase.com"], mail: ["supabase.com", "supabase.io"], paths: /^\/dashboard\/(cli\/login|sign-in|auth)/ },
};

export interface Look extends Probe { /** the box for the mail address, when it is empty */ email: boolean; /** an empty box for the code of this sign-in */ own: boolean; /** the page asks for the code of this sign-in, filled or not */ device: boolean; /** what stands in those boxes */ filled: string; /** one box for each digit of a mailed code */ split: boolean; go: string }
/** Reads a page of a sign-in in one go, and marks the one button that leads on. Reads only. */
export const LOOK = `(() => {
  const p = JSON.parse(${PROBE});
  const seen = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.visibility !== "hidden" && c.opacity !== "0"; };
  const all = s => [...document.querySelectorAll(s)].filter(seen).filter(e => !e.disabled && e.getAttribute("aria-disabled") !== "true");
  document.querySelectorAll("[data-xray-go],[data-xray-mail],[data-xray-own]").forEach(e => { e.removeAttribute("data-xray-go"); e.removeAttribute("data-xray-mail"); e.removeAttribute("data-xray-own"); });
  const mail = all("input").find(e => !e.value && (e.type === "email" || /^(email|login)$/i.test(e.name)));
  if (mail) mail.setAttribute("data-xray-mail", "");
  const device = all("input").filter(e => /user.?code/i.test(e.name + " " + e.id)), own = device.find(e => !e.value);
  if (own) own.setAttribute("data-xray-own", "");
  const text = e => (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " ");
  const never = /cancel|deny|decline|reject|sign.?up|create|google|gitlab|bitbucket|apple|sso|passkey|delete|remove|revoke|different|another|switch|log.?out|sign.?out|forgot|resend/i;
  // the last step first: a page can show "Continue" beside "Allow"
  const order = [/^(authorize|allow|approve|grant)\\b/i, /^(confirm|verify)\\b/i, /^(e-?mail me|send)( (me|a|the|my))*( (code|e-?mail|mail|verification|login|sign.in))*$/i, /^(send|get) .{0,30}(code|mail)/i, /^continue with e-?mail$/i, /^(continue|next|proceed)$/i, /^continue\\b/i, /^(sign|log) ?in$/i];
  const buttons = all("button,input[type=submit],[role=button]").filter(e => text(e).length < 60 && !never.test(text(e)));
  let go = "";
  for (const o of order) { const b = buttons.find(e => o.test(text(e))); if (b) { b.setAttribute("data-xray-go", ""); go = text(b); break; } }
  return JSON.stringify({ ...p, shown: p.shown.slice(0, 5), email: !!mail, own: !!own, device: device.length > 0, filled: device.map(e => e.value).join(""), split: !!document.querySelector("[data-xray-code]") && document.querySelector("[data-xray-code]").maxLength === 1, go });
})()`;

export type Move = { do: "own" | "email" | "mail" | "press" | "person" | "wait" | "code"; why?: string; code?: string };
/** What to do on a page. Only on the service's own sign-in pages, and only for the sign-in that X-RAY began itself. */
export function nextMove(p: Look, service: SignInService, code: string, account: string, mailTries: number, /** the code of this sign-in was typed in this window, on the page before */ typed = false, mayMail = true, /** Supabase: the sign-in that X-RAY began */ session = ""): Move {
  const site = SITES[service];
  let u: URL;
  try { u = new URL(p.url); } catch { return { do: "wait" }; }
  if (!/^https?:$/.test(u.protocol)) return { do: "wait" };
  if (!site.hosts.includes(u.host) || u.protocol !== "https:") return { do: "person", why: "Sign in there once. X-RAY remembers it." };
  if (service === "supabase" && /^\/dashboard\/cli\/login/.test(u.pathname)) {
    if (!session || u.searchParams.get("session_id") !== session) return { do: "person", why: "This page belongs to another sign-in. Close it, and start again in X-RAY." };
    const shown = /(?<![\w-])([0-9a-f]{8})(?![\w-])/.exec([...p.shown, p.text].join("\n"))?.[1];
    if (shown) return { do: "code", code: shown };
  }
  if (!site.paths.test(u.pathname)) return { do: "wait" };
  if (p.captcha) return { do: "person", why: "Solve the check on the page. X-RAY goes on by itself." };
  const bare = (x: string) => x.replace(/[\s-]+/g, "").toUpperCase(), ours = !!code && (bare(p.filled) === bare(code) || bare(p.text).includes(bare(code)));
  if (p.own && code) return { do: "own" };
  if (p.device && bare(p.filled) && !ours) return { do: "person", why: `The page has another code. Type ${code} there.` };
  const byApp = /authenticator|authentication app|\b(totp|2fa app|authy|sms|whatsapp)\b|text message|recovery code|security key|passkey|your phone/i.test(p.text);
  const code2 = p.code && !p.device;
  if (code2 && /e-?mail|inbox/i.test(p.text) && !byApp) return !mayMail ? { do: "person", why: "Type the code from your mail in the window that is open." } : mailTries < 3 ? { do: "mail" } : { do: "person", why: "The mailed code was not found. Type it in the window that is open." };
  if (p.password) return { do: "person", why: "Type your password in the window that is open. X-RAY never does that, and it is needed only once." };
  if (code2) return { do: "person", why: "This code comes from your phone. Type it in the window that is open." };
  if (p.email && account && service !== "github") return { do: "email" };
  if (p.go) {
    // Somebody else's request can look the same. So nothing is agreed to before the page has shown the code of this one, or was
    // reached by typing it.
    if (service === "github" && u.pathname.startsWith("/login/oauth")) return { do: "person", why: "This page wants something else than X-RAY began. Look at it yourself." };
    const signsIn = service === "vercel" ? !u.pathname.startsWith("/oauth/") : service === "github" ? !/^\/login\/(device|oauth)/.test(u.pathname) : !u.pathname.startsWith("/dashboard/cli/");
    if (!signsIn && service !== "supabase" && !ours && !typed) return { do: "person", why: `Check that the page belongs to the code ${code}, then approve it.` };
    return { do: "press" };
  }
  return { do: "wait" };
}

export interface Keep {
  safeToStore(): boolean;
  adopt(service: Service, name: string, token: string, made?: boolean, browser?: string): Promise<{ ok: boolean; who: string }>;
  /** a new folder for a sign-in, and what keeps it when the service says who it is */
  folder(service: Service, name: string, browser: string): { dir: string; keep: () => Promise<string> };
}
/** One account, from the first page to the encrypted store. `open` gets the page to the person or approves it. */
export async function signInAccount(service: SignInService, o: { name: string; profile: string; keep: Keep; run: Run; signal: AbortSignal; open: (s: SignIn, finished: () => boolean) => Promise<void>; start?: typeof startSignIn }): Promise<string> {
  if (!o.keep.safeToStore()) throw new Error("This computer cannot store accounts safely.");
  const place = o.keep.folder(service, o.name, o.profile);
  let over = false, kept = false, s: SignIn | undefined;
  try {
    s = await (o.start ?? startSignIn)(service, place.dir, o.run, o.signal);
    o.signal.throwIfAborted();
    const stop = () => void s!.stop();
    o.signal.addEventListener("abort", stop, { once: true });
    const got = s.done.finally(() => { over = true; });
    got.catch(() => {});
    // whoever opens the page may fail while the person still approves it by hand, so only the service decides
    const open = o.open(s, () => over).catch((e) => { if (!over) { void s!.stop(); throw e; } });
    const result = await Promise.race([got, open.then(() => got)]);
    await open.catch(() => {});
    o.signal.throwIfAborted();
    if ("folder" in result) { const who = await place.keep(); kept = true; return who; }
    const a = await o.keep.adopt(service, o.name, result.token, true, o.profile);
    if (!a.ok) throw new Error(`${SITES[service].name} did not accept the new sign-in.`);
    return a.who || SITES[service].name;
  } finally { await s?.stop(); if (!kept) wipe(place.dir); }
}

export interface Hands { browser: Browser; session: string; account: string; /** the person lets X-RAY read codes from the profile's Gmail */ mail: boolean; signal: AbortSignal; say: (state: "browser" | "you" | "mail", note: string) => void; pause?: (ms: number) => Promise<void>; limit?: number }

/** Goes through the pages until the service says yes. Ends when `finished` does. */
export async function approve(service: SignInService, s: Pick<SignIn, "url" | "code" | "give">, h: Hands, finished: () => boolean): Promise<void> {
  const { browser, session, signal } = h, site = SITES[service];
  const pause = h.pause ?? ((ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); signal.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); }));
  const read = async <T,>(expression: string): Promise<T> => JSON.parse(JSON.parse(await browser.call("hutch_evaluate", { session, expression })).result);
  const type = async (mark: string, text: string) => { await browser.call("hutch_interact", { session, action: "focus", selector: `[data-xray-${mark}]` }); await browser.call("hutch_call", { session, command: "keyboard_type", args: { text } }); };
  const enter = () => browser.call("hutch_call", { session, command: "keyboard_press", args: { key: "Enter" } });
  const tried: string[] = [], pressed = new Map<string, number>();
  const began = Date.now(), session_ = URL.canParse(s.url) ? new URL(s.url).searchParams.get("session_id") ?? "" : "";
  let mailTries = 0, asked = "", typedOwn = 0, typed = false;
  h.say("browser", `Opening ${site.name}.`);
  await browser.call("hutch_navigate", { session, action: "goto", url: s.url }, 90_000);
  for (const until = Date.now() + (h.limit ?? 14 * 60_000); Date.now() < until && !finished() && !signal.aborted; ) {
    const page = await read<Look>(LOOK).catch(() => null); // it is just loading
    if (!page) { await pause(250); continue; }
    if (!/^https:\/\/github\.com\/login\/device(\/|\?|$)/.test(page.url)) typed = false; // somewhere else in between: it may be another request by now
    const move = nextMove(page, service, s.code, h.account, mailTries, typed, h.mail, session_);
    if (move.do !== "person") asked = "";
    try {
      if (move.do === "code") s.give?.(move.code!);
      else if (move.do === "own" && typedOwn++ < 3) { h.say("browser", "Typing the code."); await type("own", s.code.replace("-", "")); const after = await read<Look>(LOOK).catch(() => null); typed ||= !!after && after.filled.replace(/\W/g, "") === s.code.replace("-", ""); }
      else if (move.do === "email" && (pressed.get("email") ?? 0) < 2) { pressed.set("email", (pressed.get("email") ?? 0) + 1); h.say("browser", `Signing in as ${h.account}.`); await type("mail", h.account); await enter(); }
      else if (move.do === "mail") {
        mailTries++; h.say("mail", `Getting the code that ${site.name} mailed.`);
        const code = await mailed();
        if (code) { tried.push(code); mailTries = 0; const now = await read<Look>(LOOK); if (now.url === page.url && nextMove(now, service, s.code, h.account, 0).do === "mail") { if (now.split) await type("code", code); else await browser.call("hutch_interact", { session, action: "fill", selector: "[data-xray-code]", value: code }); await pause(400); const after = await read<Look>(LOOK).catch(() => null); if (after?.url === now.url && after.code) await enter(); } }
      } else if (move.do === "press") {
        const key = `${new URL(page.url).pathname} ${page.go}`, times = pressed.get(key) ?? 0;
        if (times < 4) { pressed.set(key, times + 1); h.say("browser", `Pressing "${page.go}".`); await browser.call("hutch_interact", { session, action: "click", selector: "[data-xray-go]" }); }
        else if (asked !== key) { asked = key; h.say("you", `Press "${page.go}" in the window that is open.`); await browser.call("hutch_call", { session, command: "bring_to_front" }).catch(() => {}); }
      } else if (move.do === "person" && asked !== move.why) { asked = move.why!; h.say("you", move.why!); await browser.call("hutch_call", { session, command: "bring_to_front" }).catch(() => {}); }
    } catch { if (signal.aborted) return; /* the page changed under it: look again */ }
    await pause(move.do === "person" ? 900 : 300);
  }
  if (!finished() && !signal.aborted) throw new Error("Nobody approved the sign-in in time. Start again when you are ready.");

  async function mailed(): Promise<string | null> {
    const here = await read<Look>(LOOK), tabs = JSON.parse(await browser.call("hutch_pages", { session, action: "list" })) as { url: string }[], same = tabs.filter((t) => t.url === here.url).length, home = tabs.findIndex((t) => t.url === here.url);
    if (same !== 1) { mailTries = 3; return null; } // it would not be certain where the code belongs
    const { new_tab_index: tab } = JSON.parse(await browser.call("hutch_pages", { session, action: "new" }));
    try {
      await browser.call("hutch_navigate", { session, action: "goto", url: MAIL_URL(site.mail) }, 90_000);
      let told = false, loaded = Date.now();
      for (const until = Date.now() + 120_000; Date.now() < until && !signal.aborted && !finished(); await pause(700)) {
        const at = await read<string>("JSON.stringify(location.hostname)").catch(() => "");
        if (at && at !== "mail.google.com") { // only the first time
          if (!told) { told = true; h.say("you", "Sign in to Gmail in the window that is open, once. Then X-RAY takes every code from there by itself."); await browser.call("hutch_call", { session, command: "bring_to_front" }).catch(() => {}); }
          continue;
        }
        // a code from an earlier sign-in would be refused, and Gmail tells only the minute
        const mails = (await read<Parameters<typeof newestCode>[0]>(MAIL_LIST).catch(() => [])).filter((m) => !(Date.parse(m.at.replace(/\u202f/g, " ")) < began - 60_000));
        const code = newestCode(mails, site.mail, tried, Date.now());
        if (code) return code;
        if (Date.now() - loaded > 5000) { await browser.call("hutch_navigate", { session, action: "reload" }).catch(() => browser.call("hutch_navigate", { session, action: "goto", url: MAIL_URL(site.mail) }, 90_000)); loaded = Date.now(); }
      }
      return null;
    } finally {
      if (!signal.aborted) { await browser.call("hutch_pages", { session, action: "close", index: tab }).catch(() => {}); await browser.call("hutch_pages", { session, action: "switch", index: home }).catch(() => {}); }
    }
  }
}
