import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Session } from "electron";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { accounts } from "../../backend/xray-accounts";
import { runXrayTool } from "../../backend/xray-link";

let dir = "";
vi.mock("electron", () => ({ app: { getPath: () => dir }, BrowserWindow: class {} }));
const { installAccounts } = await import("./social");

const cookies: Record<string, { domain: string; name: string; path: string }[]> = {};
const fake = (id: string) => ({
  getStoragePath: () => "/browser/" + id,
  cookies: { get: async () => cookies[id] ?? [], remove: async (_url: string, name: string) => { cookies[id] = (cookies[id] ?? []).filter((c) => c.name !== name); } },
  clearData: async () => {},
}) as unknown as Session;
const used = vi.fn(), opened = vi.fn();
let list: { id: string; name: string }[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "xray-accounts-"));
  list = []; used.mockClear(); opened.mockClear();
  for (const k of Object.keys(cookies)) delete cookies[k];
  const sessions = new Map<string, Session>();
  installAccounts((bot) => (bot === "apart" ? null : undefined), {
    list: () => list,
    create: async (name) => { const p = { id: "p" + list.length, name }; list.push(p); return p; },
    rename: async (id, name) => { list.find((p) => p.id === id)!.name = name; },
    remove: async (id) => { list = list.filter((p) => p.id !== id); },
  }, {
    session: async (id) => { const key = id ?? "main"; if (!sessions.has(key)) sessions.set(key, fake(key)); return sessions.get(key)!; },
    useChatProfile: used,
  }, async (...a) => { opened(...a); });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

type View = { spaces: { id: string; name: string }[]; space: string; rows: { name: string; url: string; state: string; allowed: boolean }[] };
const ask = async (input: object) => (await accounts!.request(input)) as View;
const GMAIL = "https://mail.google.com/", WHATSAPP = "https://web.whatsapp.com/";
const state = (v: View, url: string) => v.rows.find((r) => r.url === url)?.state;

it("keeps one site apart in several profiles", async () => {
  cookies.main = [{ domain: "mail.google.com", name: "SID", path: "/" }];
  const work = await ask({ action: "addProfile", name: "Work" });
  expect(work.spaces.map((s) => s.name)).toEqual(["Main", "Work"]);
  expect(state(work, GMAIL)).toBe("Not signed in");
  expect(state(await ask({}), GMAIL)).toBe("Signed in");
  await ask({ space: work.space, action: "allow", url: GMAIL, allowed: false });
  expect((await ask({})).rows.find((r) => r.url === GMAIL)?.allowed).toBe(true);
  await expect(ask({ action: "addProfile", name: "work" })).rejects.toThrow("no other profile");
  await expect(ask({ action: "addProfile", name: "main" })).rejects.toThrow();
  expect((await ask({ space: work.space, action: "removeProfile" })).spaces).toHaveLength(1);
  // a window that still shows the removed profile must not reach the main one
  await expect(ask({ space: work.space, action: "out", url: GMAIL })).rejects.toThrow("gone");
  expect(state(await ask({ space: work.space }), GMAIL)).toBe("Signed in");
});

it("remembers a sign-in window for sites that hide their state, and forgets it on sign-out", async () => {
  const { space } = await ask({ action: "addProfile", name: "Shop" });
  const v = await ask({ space, action: "open", url: WHATSAPP });
  expect(opened.mock.calls[0]?.[2]).toBe("Shop");
  expect(state(v, WHATSAPP)).toBe("Opened before");
  expect(state(await ask({}), WHATSAPP)).toBe("Unknown");
  expect(state(await ask({ space, action: "out", url: WHATSAPP }), WHATSAPP)).toBe("Unknown");
});

it("lets a bot choose among profiles, but not one that was set apart, nor a chat outside", async () => {
  const { space } = await ask({ action: "addProfile", name: "Work" });
  await ask({ space, action: "open", url: WHATSAPP });
  const rows = await accounts!.list("bot");
  expect(rows.filter((r) => r.profile === "Work").map((r) => r.name)).toEqual(["WhatsApp"]);
  expect(await accounts!.list("apart")).toEqual([]);
  expect(await runXrayTool("use_account_profile", { profile: "work" }, false, "bot", "chat")).toMatchObject({ success: true });
  expect(used).toHaveBeenCalledWith("chat", space);
  used.mockClear();
  for (const [args, external, bot] of [[{ profile: "Work" }, true, "bot"], [{ profile: "Work" }, false, "apart"], [{ profile: "None" }, false, "bot"], [{}, false, "bot"]] as const)
    expect(await runXrayTool("use_account_profile", args, external, bot, "chat")).toMatchObject({ success: false });
  expect(used).not.toHaveBeenCalled();
});
