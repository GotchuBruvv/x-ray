import { createCipheriv, createECDH, randomBytes } from "node:crypto";
import { mkdtempSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { approve, nextMove, openToken, readCode, signInAccount, type Look } from "../apps/desktop/electron/signIn";
import { chromePrompt } from "../apps/desktop/electron/setupGuide";
import { RECIPES } from "../apps/desktop/electron/setupSteps";

const look = (x: Partial<Look>): Look => ({ url: "https://vercel.com/oauth/device?user_code=ABCD-EFGH", password: false, captcha: false, code: false, text: "", shown: [], email: false, own: false, device: false, filled: "", split: false, go: "", ...x });

describe("signing in with a service's own code", () => {
  it("reads the code that each program prints", () => {
    expect(readCode("github", "\n! First copy your one-time code: 1A2B-3C4D\nOpen this URL to continue in your web browser: https://github.com/login/device\n")).toEqual({ code: "1A2B-3C4D", url: "https://github.com/login/device" });
    expect(readCode("vercel", "\x1b[1m  Visit https://vercel.com/oauth/device?user_code=ABCD-EFGH\x1b[0m\n")).toEqual({ code: "ABCD-EFGH", url: "https://vercel.com/oauth/device?user_code=ABCD-EFGH" });
    expect(readCode("vercel", "Visit https://vercel.com/oauth/device?user_code=ABCD-E")).toBeNull();
    expect(readCode("vercel", "Visit https://vercel.com.evil.example/oauth/device?user_code=ABCD-EFGH")).toBeNull();
  });
  it("opens Supabase's sealed token", () => {
    const mine = createECDH("prime256v1"), theirs = createECDH("prime256v1"); mine.generateKeys(); theirs.generateKeys();
    const nonce = randomBytes(12), c = createCipheriv("aes-256-gcm", theirs.computeSecret(mine.getPublicKey()), nonce), body = Buffer.concat([c.update("made-up"), c.final(), c.getAuthTag()]).toString("hex");
    expect(openToken(mine.computeSecret(theirs.getPublicKey()), body, nonce.toString("hex"))).toBe("made-up");
  });
  it("presses only on the service's own sign-in pages", () => {
    expect(nextMove(look({ go: "Allow", text: "Code ABCD-EFGH" }), "vercel", "ABCD-EFGH", "", 0).do).toBe("press");
    expect(nextMove(look({ go: "Allow", filled: "ABCDEFGH", device: true }), "vercel", "ABCD-EFGH", "", 0).do).toBe("press");
    expect(nextMove(look({ url: "https://evil.example/oauth/device", go: "Allow" }), "vercel", "ABCD-EFGH", "", 0).do).toBe("person");
    expect(nextMove(look({ url: "http://vercel.com/oauth/device", go: "Allow" }), "vercel", "ABCD-EFGH", "", 0).do).toBe("person");
    expect(nextMove(look({ url: "https://vercel.com/team/settings", go: "Confirm" }), "vercel", "ABCD-EFGH", "", 0).do).toBe("wait");
    expect(nextMove(look({ url: "https://vercel.com/oauth/device?user_code=ZZZZ-ZZZZ", text: "ZZZZ-ZZZZ", go: "Allow" }), "vercel", "ABCD-EFGH", "", 0).do).toBe("person");
  });
  it("agrees to nothing before the page has shown that it belongs to this sign-in", () => {
    for (const go of ["Allow", "Continue", "Authorize"]) expect(nextMove(look({ go }), "vercel", "ABCD-EFGH", "", 0).do, go).toBe("person"); // the address alone says nothing
    const at = { url: "https://github.com/login/device/confirmation", go: "Authorize github" };
    expect(nextMove(look(at), "github", "ABCD-EFGH", "", 0, false).do).toBe("person");
    expect(nextMove(look(at), "github", "ABCD-EFGH", "", 0, true).do).toBe("press");
    expect(nextMove(look({ ...at, device: true, filled: "ZZZZZZZZ" }), "github", "ABCD-EFGH", "", 0, true).do).toBe("person");
  });
  it("knows Supabase's page by its session, and never agrees to another app of GitHub", () => {
    const at = { url: "https://supabase.com/dashboard/cli/login?session_id=s1", text: "Your code a3f91c07" };
    expect(nextMove(look(at), "supabase", "", "", 0, false, true, "s1")).toEqual({ do: "code", code: "a3f91c07" });
    expect(nextMove(look(at), "supabase", "", "", 0, false, true, "s2").do).toBe("person");
    expect(nextMove(look({ url: "https://github.com/login/oauth/authorize?client_id=x", go: "Authorize x" }), "github", "ABCD-EFGH", "", 0, true).do).toBe("person");
  });
  it("leaves the mailbox alone when the person did not allow it", () => {
    expect(nextMove(look({ url: "https://vercel.com/login", code: true, text: "We sent a code to your email" }), "vercel", "A", "", 0, false, false).do).toBe("person");
  });
  it("leaves passwords, phone codes and checks to the person", () => {
    const at = { url: "https://github.com/login" };
    expect(nextMove(look({ ...at, password: true, go: "Sign in" }), "github", "A", "me@x.y", 0).do).toBe("person");
    expect(nextMove(look({ ...at, captcha: true, go: "Continue" }), "github", "A", "", 0).do).toBe("person");
    expect(nextMove(look({ ...at, code: true, text: "Enter the code from your authenticator app or e-mail" }), "github", "A", "", 0).do).toBe("person");
    expect(nextMove(look({ ...at, code: true, text: "We sent a code to your email" }), "github", "A", "", 0).do).toBe("mail");
  });
  it("does not take the boxes for its own code for a mailed one", () => {
    const at = { url: "https://github.com/login/device", code: true, device: true, text: "Enter the code" };
    expect(nextMove(look({ ...at, own: true }), "github", "ABCD-EFGH", "", 0).do).toBe("own");
    expect(nextMove(look({ ...at, filled: "ABCDEFGH", go: "Continue" }), "github", "ABCD-EFGH", "", 0).do).toBe("press");
  });
  it("goes through a whole sign-in with a mailed code and never the old one", async () => {
    let page = "email", typed = ""; const did: string[] = [], now = Date.now(); let over = false, tab = 0;
    const pages: Record<string, Look> = { email: look({ url: "https://vercel.com/login", email: true, go: "Continue with Email" }), code: look({ url: "https://vercel.com/login", code: true, text: "We sent a code to your email inbox" }), allow: look({ text: "ABCD-EFGH", go: "Allow" }) };
    const call = async (name: string, a: any) => {
      if (name === "hutch_evaluate") { if (tab && /location/.test(a.expression)) return JSON.stringify({ result: JSON.stringify("mail.google.com") }); if (/zA/.test(a.expression)) return JSON.stringify({ result: JSON.stringify([{ from: "x@vercel.com", text: "code 111111", at: new Date(now - 600_000).toISOString(), fresh: true }, { from: "x@evil.example", text: "code 222222", at: new Date(now + 1000).toISOString(), fresh: true }, { from: "x@vercel.com", text: "code 333333", at: new Date(now + 1000).toISOString(), fresh: true }]) }); return JSON.stringify({ result: JSON.stringify(pages[page]) }); }
      if (name === "hutch_pages") { if (a.action === "list") return JSON.stringify([{ url: pages[page].url }]); if (a.action === "new") { tab = 1; return '{"new_tab_index":1}'; } if (a.action === "close") tab = 0; return ""; }
      if (name === "hutch_interact" && a.action === "fill") { did.push(a.value); if (a.value === "333333") page = "allow"; }
      if (a.command === "keyboard_type") { typed = a.args.text; did.push(typed); if (typed === "333333") page = "allow"; }
      if (a.command === "keyboard_press" && page === "email") page = "code";
      if (name === "hutch_interact" && a.action === "click") { did.push(pages[page].go); over = true; }
      return "";
    };
    await approve("vercel", { url: "https://vercel.com/x", code: "ABCD-EFGH" }, { browser: { call, close: async () => {} }, session: "s", account: "me@x.y", mail: true, signal: new AbortController().signal, say: () => {}, pause: async () => {}, limit: 5000 }, () => over);
    expect(did).toEqual(["me@x.y", "333333", "Allow"]);
  });
  it("keeps an account only when the service agreed, and leaves nothing behind", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "xray-sign-")), "a"), kept: string[] = [];
    const keep = { safeToStore: () => true, adopt: async (_s: any, _n: string, t: string, _m?: boolean, b?: string) => { kept.push(t + b); return { ok: true, who: "me" }; }, folder: () => ({ dir, keep: async () => "me" }) };
    const go = (done: Promise<any>) => { mkdirSync(dir, { recursive: true }); return signInAccount("github", { name: "n", profile: "p", keep, run: async () => "", signal: new AbortController().signal, open: async () => {}, start: async () => ({ url: "", code: "", done, stop() {} }) }); };
    await expect(go(Promise.reject(new Error("The sign-in was not approved.")))).rejects.toThrow("not approved");
    expect([kept, existsSync(dir)]).toEqual([[], false]);
    expect(await go(Promise.resolve({ token: "t" }))).toBe("me");
    expect([kept, existsSync(dir)]).toEqual([["tp"], false]);
  });
  it("tells Claude in Chrome the code and what it must not do", () => {
    const p = chromePrompt({ ...RECIPES.vercel, approve: { code: "ABCD-EFGH" } }, { name: "Work", account: "me@x.y", several: true });
    expect(p).toContain("ABCD-EFGH"); expect(p).toMatch(/Passwords.*are for the person/);
  });
});
