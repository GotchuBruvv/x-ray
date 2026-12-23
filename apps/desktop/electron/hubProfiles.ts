import { clipboard } from "electron";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { profileNames, matchesToken, tokenServices, type BrowserProfile, type TokenWait } from "@xray/engine";

export type Link = Pick<BrowserProfile, "id" | "linkedAt" | "tokens" | "hutchProfile"> & { locked: string };
const mac = process.platform === "darwin";
const browsers = [
  ["chrome", "Google/Chrome", "Google/Chrome", "chrome", "Google Chrome"],
  ["edge", "Microsoft/Edge", "Microsoft Edge", "msedge", "Microsoft Edge"],
  ["brave", "BraveSoftware/Brave-Browser", "BraveSoftware/Brave-Browser", "brave", "Brave Browser"],
] as const;

function available() {
  const rows: { browser: BrowserProfile["browser"]; dir: string; name: string; account: string; file: string; data?: string }[] = [];
  if (mac) rows.push({ browser: "safari", dir: "Default", name: "Default", account: "", file: "/usr/bin/open" });
  if (!mac && process.platform !== "win32") return rows;
  const local = process.env.LOCALAPPDATA || join(homedir(), "AppData/Local");
  for (const [browser, winDir, macDir, exe, app] of browsers) try {
    const state = join(mac ? join(homedir(), "Library/Application Support", macDir) : join(local, winDir, "User Data"), "Local State");
    const info = lstatSync(state);
    if (!info.isFile() || info.size > 16777216) continue;
    const paths = mac ? ["/Applications", join(homedir(), "Applications")].map(d => join(d, app + ".app/Contents/MacOS", app)) :
      [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], local].flatMap(d => d ? [join(d, winDir, "Application", exe + ".exe")] : []);
    const file = paths.find(p => existsSync(p)) ?? "";
    for (const p of profileNames(readFileSync(state, "utf8"))) rows.push({ browser, file, data: join(state, "..", p.dir), ...p });
  } catch { /* Browser absent or inaccessible. */ }
  return rows;
}
const slug = (browser: string, dir: string) => browser + "-" + dir.toLowerCase().replace(" ", "-");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

/** Claude in Chrome, by Anthropic. */
export const EXTENSION = "fcoeoabgfenejglbffodgkkbkcdhcgfn";
const hasExtension = (data: string | undefined) => { try { return !!data && readdirSync(join(data, "Extensions", EXTENSION)).some(v => /^\d/.test(v)); } catch { return false; } };

export function browserHub(links: Link[], lock: (s: string) => string, save: () => void, change: () => void,
  capture: (service: string, name: string, key: string, profile: string) => Promise<boolean>, discover = available) {
  let waiting: TokenWait | null = null, timer: NodeJS.Timeout | undefined;
  function profiles(): BrowserProfile[] {
    return discover().map(({ browser, dir, name, account, file }) => {
      const id = slug(browser, dir), link = links.find(l => l.id === id);
      return { browser, id, name, account, linked: !!link, linkedAt: link?.linkedAt ?? null, tokens: link?.tokens ?? [], canOpen: !!file, hutchProfile: link?.hutchProfile ?? "" };
    });
  }
  let generation = 0, ended: (() => void) | undefined;
  function stop() {
    generation++;
    clearInterval(timer);
    if (waiting?.state === "waiting") { waiting = { ...waiting, state: "ended", note: "Stopped waiting for a token." }; change(); const tell = ended; ended = undefined; tell?.(); }
  }
  /** `url` and `fits` replace what is usual for a service; `done` hears how it ended. */
  async function make(profile: string, service: string, own?: { automate?: ((name: string, account: string) => Promise<void>) | undefined; url: string; fits: (key: string) => boolean; done: (state: TokenWait["state"], note: string) => void }): Promise<TokenWait> {
    const p = discover().find(x => slug(x.browser, x.dir) === profile), s = own ? { url: own.url } : tokenServices.find(x => x.id === service), link = links.find(l => l.id === profile);
    if (!p?.file || !s || !link) throw new Error("Choose a linked profile and a service.");
    stop();
    const current = generation, start = digest(await clipboard.readText());
    if (generation !== current || !links.includes(link)) throw new Error("The request ended.");
    const child = own?.automate ? undefined : spawn(p.file, p.browser === "safari" ? ["-a", "Safari", s.url] : ["--profile-directory=" + p.dir, s.url], { shell: false, stdio: "ignore", windowsHide: true });
    child?.unref();
    const wait: TokenWait = { profile, service, state: "waiting", until: Date.now() + (own?.automate ? 330000 : 300000), note: "Copy the new token within five minutes." };
    waiting = wait;
    const finish = (state: TokenWait["state"], note: string) => {
      if (waiting !== wait || waiting.state !== "waiting") return;
      clearInterval(timer); ended = undefined;
      waiting = { ...wait, state, note }; change(); own?.done(state, note);
    };
    ended = () => own?.done("ended", "Stopped waiting for a token.");
    child?.once("error", () => finish("ended", "Could not open the browser."));
    let busy = false;
    const check = async () => {
      if (busy || waiting !== wait) return;
      busy = true;
      if (Date.now() >= wait.until) return stop();
      try {
        const key = await clipboard.readText();
        if (waiting !== wait) return;
        if (Date.now() >= wait.until) return stop();
        if (!(own ? own.fits(key) : matchesToken(service, key)) || digest(key) === start) return;
        clearInterval(timer);
        const name = (p.name || link.hutchProfile).slice(0, 40);
        const ok = await capture(service, name, key, profile);
        if (waiting !== wait) return;
        if (await clipboard.readText() === key && waiting === wait) await clipboard.clear();
        if (waiting !== wait) return;
        if (ok) {
          link.tokens = [...link.tokens.filter(t => t.service !== service), { service, name }];
          save();
        }
        finish(ok ? "saved" : "refused", ok ? "The token was saved." : "The service refused the token.");
      } catch { finish("refused", "Could not save the token."); } finally { busy = false; }
    };
    timer = setInterval(check, 1000);
    change();
    if (own?.automate) { // the token is taken and cleared from the clipboard as soon as it is copied, not when the helper is done talking
      try { await own.automate(p.name, p.account); await check(); }
      catch (error) { await check(); if (waiting !== wait) return wait; ended = undefined; stop(); throw error; }
    }
    return wait;
  }
  /** Opens the page in the person's own browser profile and waits until a new token is copied there. */
  const byHand = (profile: string, service: string, url: string, fits: (key: string) => boolean, signal: AbortSignal, automate?: (name: string, account: string) => Promise<void>) => new Promise<{ ok: boolean; note: string }>((resolve, reject) => {
    signal.addEventListener("abort", stop, { once: true });
    const done = (state: TokenWait["state"], note: string) => { signal.removeEventListener("abort", stop); resolve({ ok: state === "saved", note }); };
    make(profile, service, { url, fits, done, automate }).catch(e => { signal.removeEventListener("abort", stop); reject(e); });
  });
  /** Chrome lets nobody add an extension but the person. So its page is opened in the right profile, and one press there is enough. */
  const extension = async (profile: string, signal: AbortSignal, ask: () => void, every = 1500, time = 5 * 60_000): Promise<boolean> => {
    const find = () => discover().find(x => slug(x.browser, x.dir) === profile), p = find();
    if (!p?.file || p.browser === "safari") return false;
    if (hasExtension(p.data)) return true;
    ask();
    spawn(p.file, ["--profile-directory=" + p.dir, `https://chromewebstore.google.com/detail/claude/${EXTENSION}`], { shell: false, stdio: "ignore", windowsHide: true }).once("error", () => {}).unref();
    for (const until = Date.now() + time; Date.now() < until && !signal.aborted; await new Promise(r => setTimeout(r, every))) if (hasExtension(find()?.data)) { await new Promise(r => setTimeout(r, every * 2)); return true; } // it needs a moment to start
    return false;
  };
  const names = () => Object.fromEntries(profiles().filter(p => p.linked).map(p => [p.id, p.name]));
  const find = (id: string) => discover().find(x => slug(x.browser, x.dir) === id);
  /** Opens a page in exactly this profile of the person's own browser. */
  const openIn = (id: string, url: string): boolean => {
    const p = find(id);
    if (!p?.file || !/^https:\/\//.test(url)) return false;
    spawn(p.file, p.browser === "safari" ? ["-a", "Safari", url] : ["--profile-directory=" + p.dir, url], { shell: false, stdio: "ignore", windowsHide: true }).once("error", () => {}).unref();
    return true;
  };
  const mailOf = (id: string) => { const a = find(id)?.account ?? ""; return /^[^\s@]+@[^\s@]+$/.test(a) ? a : ""; };
  return { byHand, extension, names, openIn, mailOf, copied: async () => String(await clipboard.readText()), api: {
    profiles: async () => ({ profiles: profiles(), services: tokenServices, waiting }),
    profilesLink: async (ids: string[]) => {
      const rows = profiles();
      if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => !rows.some(r => r.id === id))) throw new Error("Choose profiles from the list.");
      const fresh = [...new Set(ids)].filter(id => !links.some(l => l.id === id));
      links.push(...fresh.map(id => ({ id, locked: lock(randomBytes(32).toString("hex")), linkedAt: new Date().toISOString(), hutchProfile: id, tokens: [] })));
      save(); return profiles();
    },
    profileUnlink: async (id: string) => {
      const i = links.findIndex(l => l.id === id);
      if (i < 0) throw new Error("Choose a linked profile.");
      if (waiting?.profile === id) stop();
      links.splice(i, 1); save(); return profiles();
    },
    tokenMake: async (profile: string, service: string) => make(profile, service),
    tokenStop: async () => stop(),
  } };
}
