import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, type Session } from "electron";
import { z } from "zod";
import { personalWindows, connectAccounts, denied, matches, sites, stateOf, website, type Site } from "../../backend/xray-accounts";

const preferences = z.record(z.string(), z.object({
  custom: z.array(z.object({ name: z.string(), url: z.string() })),
  /** the sites that the person switched off for bots; everything else is on */
  off: z.array(z.string()),
}));
const request = z.object({
  agent: z.string().optional(),
  action: z.enum(["list", "add", "allow", "open", "out"]).default("list"),
  name: z.string().default(""),
  url: z.string().default(""),
  allowed: z.boolean().default(false),
});

/** Only where a cookie belongs and what it is called; its value is dropped at once and goes nowhere. */
async function cookieNames(target: Session) {
  try { return (await target.cookies.get({})).map(({ domain, name }) => ({ host: domain ?? "", name })); }
  catch { return; }
}

async function visit(target: Session, site: Site) {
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
  const title = () => { if (win.isDestroyed() || !URL.canParse(win.webContents.getURL())) return; win.setTitle(new URL(win.webContents.getURL()).origin + " | Close this window when finished"); };
  win.webContents.on("did-navigate", title);
  const closed = new Promise<void>((resolve) => win.once("closed", () => resolve()));
  try { await win.loadURL(site.url); } catch {
    if (!win.isDestroyed()) { win.destroy(); throw new Error("Could not open this site."); }
  }
  await closed;
}

type Person = { id: string; name: string; group: string };
export function installAccounts(people: () => Person[], sessionFor: (id: string) => Promise<Session>) {
  const file = join(app.getPath("userData"), "xray-sites.json");
  let data: z.infer<typeof preferences> = {};
  try { data = preferences.parse(JSON.parse(readFileSync(file, "utf8"))); } catch { /* Nothing switched off yet. */ }
  const rules = new WeakMap<Session, { all: Site[]; allowed: Set<string> }>();
  function config(target: Session) {
    const path = target.getStoragePath();
    if (!path) throw new Error("Choose a persistent browser.");
    const prefs = data[path] ??= { custom: [], off: [] };
    const all = [...sites, ...prefs.custom.map((item) => website(item.name, item.url))];
    const allowed = new Set(all.map((item) => item.url).filter((url) => !prefs.off.includes(url)));
    function save() {
      rules.delete(target);
      writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
    }
    function allow(site: Site, on: boolean) {
      const next = new Set(prefs.off);
      if (on) next.delete(site.url);
      else next.add(site.url);
      prefs.off = [...next];
      save();
    }
    return { prefs, all, allowed, allow, save };
  }
  async function rows(target: Session) {
    const names = await cookieNames(target);
    const { all, allowed } = config(target);
    return all.map((s) => ({ name: s.name, url: s.url, state: stateOf(s, names), allowed: allowed.has(s.url) }));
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
    async list(id) {
      if (!people().some((p) => p.id === id)) return [];
      return rows(await sessionFor(id));
    },
    async request(input) {
      const q = request.parse(input);
      const bots = people();
      const groups = [...new Set(bots.map((p) => p.group))].map((group) => {
        const members = bots.filter((p) => p.group === group);
        return { id: members[0]!.id, name: members.map((p) => p.name).join(", ") };
      });
      const agent = q.agent ?? groups[0]?.id;
      if (!agent || !groups.some((g) => g.id === agent)) return { groups, rows: [] };
      const long = q.action === "open" || q.action === "out"; // the rest works while a sign-in window is open
      if (long && busy) throw new Error("Finish the open sign-in first.");
      if (long) busy = true;
      try {
        const target = await sessionFor(agent);
        const { all, allow, save, prefs } = config(target);
        if (q.action === "add") {
          const s = website(q.name, q.url);
          if (all.some((a) => a.name.toLowerCase() === s.name.toLowerCase() ||
            a.domains.some((d) => matches(s.domains[0]!, d) || matches(d, s.domains[0]!))))
            throw new Error("Already listed.");
          prefs.custom.push({ name: s.name, url: s.url });
          save();
        } else if (q.action !== "list") {
          const s = all.find((item) => item.url === q.url);
          if (!s) throw new Error("Choose a listed website.");
          if (q.action === "allow") allow(s, q.allowed);
          if (q.action === "out") {
            for (const c of await target.cookies.get({})) { // also those of its other addresses, such as old.reddit.com
              const host = (c.domain ?? "").replace(/^\./, "");
              if (s.domains.some((d) => matches(host, d))) await target.cookies.remove(`https://${host}${c.path ?? "/"}`, c.name);
            }
            await target.clearData({ origins: [...new Set([new URL(s.url).origin, ...s.domains.map((d) => "https://" + d)])],
              dataTypes: ["cookies", "localStorage", "indexedDB", "serviceWorkers", "cache"] });
          }
          if (q.action === "open") await visit(target, s);
        }
        return { groups, agent, rows: await rows(target) };
      } finally { if (long) busy = false; }
    },
  });
}
