import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";

// Mount just the React page, with an in-memory bridge. No Electron or real agents.
const extension = createRequire(new URL("../apps/extension/package.json", import.meta.url));
const { build } = extension("esbuild") as typeof import("../apps/extension/node_modules/esbuild");
const { chromium } = extension("playwright-core") as typeof import("../apps/extension/node_modules/playwright-core");

it("shows today's films, manages the team and hides unsupported controls", async () => {
  const result = await build({
    bundle: true, write: false, outdir: "out", jsx: "automatic", loader: { ".css": "css" },
    stdin: { resolveDir: resolve("apps/desktop/src"), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import { PublishingPage, today } from "./components/PublishingPage";
      import "./styles/app.css";
      let bots = [], makes = 0;
      const project = { name: "Films", folder: "a", goal: 7, board: {
        platforms: [{id:"x", name:"X"}], at: Date.now(), items: [
          {id:"1", title:"Online", kind:"Short", on:{x:{state:"posted",at:today()}}},
          {id:"2", title:"New", kind:"Short", file:"launch-video/shorts/new/new.mp4", missing:["captions"], on:{}}
        ]
      }};
      window.calls = [];
      Object.assign(window.bridge, {
        projects: async () => [project],
        publishing: async () => window.gone ? [{...project,folder:"c",name:"Other",browser:""}] : window.empty ? [{...project,browser:"",board:{platforms:[],items:[],at:0,note:""}}] : [{...project,browser:"Work"}, {...project,folder:"b",name:"Standalone",browser:"",board:{...project.board,platforms:[{id:"x",name:"X",account:"one"},{id:"x-2",name:"X",account:"two"}]}}],
        filmPicture: async (folder, file) => { window.calls.push("picture " + file); return "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA="; },
        projectAccounts: async f => f === "a" ? [{service:"github",who:"octo",signedIn:true}] : [],
        contentTeam: async (folder, ask) => {
          window.calls.push(ask);
          if (folder === "b") throw Error("The agents are part of the X-RAY app.");
          if (ask.what === "make") bots = ["maker","poster","checker"].slice(0, ++makes+1).map(role => ({role,id:role,model:"claude-opus-5-6",on:role==="maker"?null:true}));
          if (ask.what === "off") bots.forEach(b => b.on = false);
          return bots.slice();
        }
      });
      createRoot(document.body).render(<PublishingPage say={console.error} onAccounts={() => window.calls.push("accounts")}/>);
    ` },
    plugins: [{ name: "bridge", setup(ctx) {
      ctx.onResolve({ filter: /\/lib\/api$/ }, () => ({ path: "bridge", namespace: "mock" }));
      ctx.onResolve({ filter: /\/lib\/icons$/ }, () => ({ path: "icons", namespace: "icons" })); // Vite collects those
      ctx.onLoad({ filter: /.*/, namespace: "icons" }, () => ({ contents: "export const iconBitmap = () => undefined, iconUrl = () => null, onIconsChanged = () => () => {}, onIconChanged = () => () => {};" }));
      ctx.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: "export const api = window.bridge = {}" }));
    } }],
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    const empty = await browser.newPage();
    await empty.evaluate("window.empty = true");
    for (const target of [empty, page]) for (const file of result.outputFiles) {
      if (file.path.endsWith(".css")) await target.addStyleTag({ content: file.text });
      else await target.addScriptTag({ content: file.text });
    }
    await empty.getByText("Set up the three agents").waitFor({ timeout: 3000 });
    await empty.getByText("Nothing here yet.", { exact: false }).waitFor();
    await empty.close();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.getByText("1 of 7 today").waitFor();
    await page.getByText("Browser profile: Work").waitFor();
    // each film shows its own picture, and the last seven days are drawn
    await page.locator("tbody tr").last().scrollIntoViewIfNeeded();
    await page.locator(".film-picture img").first().waitFor();
    expect(await page.evaluate("window.calls")).toContain("picture launch-video/shorts/new/new.mp4");
    expect(await page.getByRole("img", { name: /^Last seven days: .* 1$/ }).count()).toBe(1);
    // the marks are only decoration: nothing that is read aloud depends on them
    expect(await page.locator(".publishing svg:not([aria-hidden=true])").count()).toBe(await page.locator(".publishing [aria-hidden=true] svg:not([aria-hidden=true])").count());
    await page.getByText("GitHub: octo").waitFor();
    await button("Accounts").click();
    expect(await page.evaluate("window.calls")).toContain("accounts");
    await button("Set up the three agents").click();
    await button("Bring back").click();
    await page.getByText("Content Checker", { exact: true }).waitFor();
    expect(await page.getByText("Claude Opus 5.6", { exact: true }).count()).toBe(3);
    const wish = page.getByRole("textbox");
    await wish.fill("the ocean");
    await wish.press("Control+Enter");
    await page.getByText("Sent to Video Maker.").waitFor();
    expect(await wish.inputValue()).toBe("");
    await button("Daily work on").click();
    await button("Daily work off").waitFor();
    expect(await page.evaluate("window.calls")).toContainEqual({ what: "say", role: "maker", text: "Make a film about this and store it in its folder: the ocean" });
    await button("Not planned").click();
    expect(await page.locator("tbody").innerText()).toMatch(/New[\s\S]*Still missing: captions[\s\S]*Not planned/i);
    expect(await page.locator("tbody tr").count()).toBe(1);
    for (const width of [360, 900]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.locator(".publishing").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await page.getByLabel("Project", { exact: true }).selectOption("b");
    await page.getByText("Standalone, last changed", { exact: false }).last().waitFor();
    expect(await page.getByText("The three agents").count()).toBe(0);
    await button("X (two)").waitFor();
    await page.getByLabel("Project", { exact: true }).selectOption("*");
    expect(await page.locator("tbody tr").count()).toBe(2);
    expect(await page.locator("tbody").innerText()).toMatch(/Films[\s\S]*Work[\s\S]*X 1 of 7[\s\S]*Standalone[\s\S]*none linked/);
    await button("Films").click();
    await page.getByText("Browser profile: Work").waitFor();
    // the chosen project goes away for a moment: no other one may take its place under the buttons
    await page.evaluate("window.gone = true");
    await page.getByText("is not there at the moment", { exact: false }).waitFor({ timeout: 20000 });
    expect(await page.getByText("The three agents").count()).toBe(0);
  } finally { await browser.close(); }
}, 60000);
