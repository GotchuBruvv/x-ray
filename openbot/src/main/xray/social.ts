import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, type Session } from "electron";
import { z } from "zod";
import { personalWindows, connectAccounts, denied, matches, sites, stateOf, website, type Site } from "../../backend/xray-accounts";

const preferences = z.record(z.string(), z.object({
  custom: z.array(z.object({ name: z.string(), url: z.string() })),
  /** the sites that the person switched off for bots; everything else is on */
  off: z.array(z.string()),
  /** opened in a sign-in window at least once */
  opened: z.array(z.string()).default([]),
}));
const request = z.object({
  space: z.string().default("main"),
  action: z.enum(["list", "add", "allow", "open", "out", "addProfile", "renameProfile", "removeProfile"]).default("list"),
  name: z.string().default(""),
  url: z.string().default(""),
  allowed: z.boolean().default(false),
});

/** Only where a cookie belongs and what it is called; its value is dropped at once and goes nowhere. */
async function cookieNames(target: Session) {
  try { return (await target.cookies.get({})).map(({ domain, name }) => ({ host: domain ?? "", name })); }
  catch { return; }
}

async function visit(target: Session, site: Site, profile: string) {
  const win = new BrowserWindow({
    width: 1080, height: 820, autoHideMenuBar: true,
    webPreferences: { session: target, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  personalWindows.add(win.webContents);
  // "Continue with Google" and the like open a small window that must keep its link to this one.
  const popups = (from: BrowserWindow) => {
    from.webContents.setWindowOpenHandler(({ url }) => /^(?:https:\/\/|about:blank$)/.test(url) || url === ""
      ? { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, parent: win, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } }
      : { action: "deny" });
    from.webContents.on("did-create-window", (popup) => { personalWindows.add(popup.webContents); popups(popup); });
  };
  popups(win);
  win.on("page-title-updated", (event) => event.preventDefault());
  const title = () => { if (win.isDestroyed() || !URL.canParse(win.webContents.getURL())) return; win.setTitle(`${profile}: ${new URL(win.webContents.getURL()).origin} | Close this window when you are signed in`); };
  win.webContents.on("did-navigate", title);
  const closed = new Promise<void>((resolve) => win.once("closed", () => resolve()));
  try { await win.loadURL(site.url); } catch {
    if (!win.isDestroyed()) { win.destroy(); throw new Error("Could not open this site."); }
  }
  await closed;
}

/** The accounts that everything uses unless a profile is chosen. */
const MAIN = { id: "main", name: "Main" };
export interface AccountProfiles {
  list(): { id: string; name: string }[];
  create(name: string): Promise<{ id: string }>;
  rename(id: string, name: string): Promise<unknown>;
  /** also signs out of everything in it */
  remove(id: string): Promise<unknown>;
}
export interface AccountBrowser {
  session(profile: string | null): Promise<Session>;
  useChatProfile(thread: string, profile: string | null): void;
}

/** `ownProfile`: undefined for a bot that uses the main browser, else the profile it is set to, or null for a browser of its own. */
export function installAccounts(ownProfile: (bot: string) => string | null | undefined, profiles: AccountProfiles, browser: AccountBrowser, show = visit) {
  const file = join(app.getPath("userData"), "xray-sites.json");
  let data: z.infer<typeof preferences> = {};
  try { data = preferences.parse(JSON.parse(readFileSync(file, "utf8"))); } catch { /* Nothing switched off yet. */ }
  const rules = new WeakMap<Session, { all: Site[]; allowed: Set<string> }>();
  const spaces = () => [MAIN, ...profiles.list().map(({ id, name }) => ({ id, name }))];
  const sessionOf = (id: string) => browser.session(id === MAIN.id ? null : id);
  function config(target: Session) {
    const path = target.getStoragePath();
    if (!path) throw new Error("Choose a persistent browser.");
    const prefs = data[path] ??= { custom: [], off: [], opened: [] };
    const all = [...sites, ...prefs.custom.map((item) => website(item.name, item.url))];
    const allowed = new Set(all.map((item) => item.url).filter((url) => !prefs.off.includes(url)));
    function save() {
      rules.delete(target);
      writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
    }
    return { prefs, all, allowed, save };
  }
  async function rows(target: Session) {
    const names = await cookieNames(target);
    const { all, allowed, prefs } = config(target);
    return all.map((s) => {
      const state = stateOf(s, names);
      // Some sites, such as WhatsApp, keep the sign-in where only their own page can see it.
      return { name: s.name, url: s.url, state: state === "Unknown" && prefs.opened.includes(s.url) ? "Opened before" : state, allowed: allowed.has(s.url) };
    });
  }
  let busy = false;
  connectAccounts({
    blocked(target, url) {
      let rule = rules.get(target);
      if (!rule) {
        if (!target.getStoragePath()) return false;
        const { all, allowed } = config(target);
        rule = { all, allowed };
        rules.set(target, rule);
      }
      return denied(url, rule.all, rule.allowed);
    },
    async list(bot) {
      const own = ownProfile(bot);
      if (own === null) return []; // its own browser is not in Accounts
      const seen = own === undefined ? spaces() : spaces().filter((s) => s.id === own);
      const lists = await Promise.all(seen.map(async (s) => (await rows(await sessionOf(s.id))).map((r) => ({ ...r, profile: s.name }))));
      // The main profile is told in full, so that a bot can ask for a sign-in there. Others only with what is in them.
      return lists.flatMap((list, i) => (i === 0 ? list : list.filter((r) => r.state === "Signed in" || r.state === "Opened before")));
    },
    use(bot, thread, name) {
      if (ownProfile(bot) !== undefined) return "This bot has a browser of its own. The user can change that in the bot's settings.";
      const found = spaces().find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (!found || !thread) return "There is no such profile. Call list_accounts for their names.";
      browser.useChatProfile(thread, found.id === MAIN.id ? null : found.id);
      return null;
    },
    async request(input) {
      const q = request.parse(input);
      let space = q.space;
      const long = q.action === "open" || q.action === "out" || q.action === "removeProfile"; // the rest works while a sign-in window is open
      if (long && busy) throw new Error("Finish the open sign-in first.");
      if (long) busy = true;
      try {
        if (q.action === "addProfile" || q.action === "renameProfile") {
          const name = q.name.trim();
          if (!/^[\p{L}\p{N} ._-]{1,40}$/u.test(name) || spaces().some((s) => (q.action === "addProfile" || s.id !== space) && s.name.toLowerCase() === name.toLowerCase()))
            throw new Error("Use a short name that no other profile has.");
          if (q.action === "addProfile") space = (await profiles.create(name)).id;
          else if (space !== MAIN.id) await profiles.rename(space, name);
        }
        if (!spaces().some((s) => s.id === space)) {
          // The profile was removed meanwhile. Looking may fall back to the main one; changing or signing out may not.
          if (q.action !== "list") throw new Error("This profile is gone. Choose another one.");
          space = MAIN.id;
        }
        if (q.action === "removeProfile" && space !== MAIN.id) { await profiles.remove(space); space = MAIN.id; }
        const target = await sessionOf(space);
        const { all, save, prefs } = config(target);
        if (q.action === "add") {
          const s = website(q.name, q.url);
          if (all.some((a) => a.name.toLowerCase() === s.name.toLowerCase() ||
            a.domains.some((d) => matches(s.domains[0]!, d) || matches(d, s.domains[0]!))))
            throw new Error("Already listed.");
          prefs.custom.push({ name: s.name, url: s.url });
          save();
        } else if (q.action === "allow" || q.action === "open" || q.action === "out") {
          const s = all.find((item) => item.url === q.url);
          if (!s) throw new Error("Choose a listed website.");
          const others = (list: string[]) => list.filter((url) => url !== s.url);
          if (q.action === "allow") { prefs.off = q.allowed ? others(prefs.off) : [...others(prefs.off), s.url]; save(); }
          if (q.action === "out") {
            for (const c of await target.cookies.get({})) { // also those of its other addresses, such as old.reddit.com
              const host = (c.domain ?? "").replace(/^\./, "");
              if (s.domains.some((d) => matches(host, d))) await target.cookies.remove(`https://${host}${c.path ?? "/"}`, c.name);
            }
            await target.clearData({ origins: [...new Set([new URL(s.url).origin, ...s.domains.map((d) => "https://" + d)])],
              dataTypes: ["cookies", "localStorage", "indexedDB", "serviceWorkers", "cache"] });
            prefs.opened = others(prefs.opened);
            save();
          }
          if (q.action === "open") {
            await show(target, s, spaces().find((x) => x.id === space)?.name ?? "");
            prefs.opened = [...others(prefs.opened), s.url];
            save();
          }
        }
        return { spaces: spaces(), space, rows: await rows(target) };
      } finally { if (long) busy = false; }
    },
  });
}
