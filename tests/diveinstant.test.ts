import { describe, expect, it } from "vitest";
import { AGAIN_FOR, instant, isBrowser } from "../apps/desktop/electron/diveInstant.ts";
import { readLine } from "../apps/desktop/electron/diveMind.ts";

const p = (s: string) => instant(s, "chrome.exe");
describe("short commands without a model", () => {
  it.each([
    ["scroll down", "scroll 500 500 -5"], ["Scroll up.", "scroll 500 500 5"], ["please scroll down a little", "scroll 500 500 -2"], ["Can you scroll down, please?", "scroll 500 500 -5"],
    ["page down", "scroll 500 500 -8"], ["go down two pages", "scroll 500 500 -16"], ["scroll up half a page", "scroll 500 500 4"], ["scroll down 5 times", "scroll 500 500 -10"],
    ["next tab", "key ctrl+tab"], ["Zoom in", "key ctrl+="], ["go back", "key alt+left"], ["refresh the page", "key ctrl+r"], ["scroll to the top", "key ctrl+home"], ["undo", "key ctrl+z"],
    ["press escape", "key escape"], ["hit the enter key", "key enter"], ["press page down", "key pagedown"],
    ["open notepad", "open notepad"], ["Launch Visual Studio Code", "open visual studio code"], ["open github.com", "open https://github.com"], ["Please go to YouTube.com/watch?v=dQw4w9WgXcQ.", "open https://YouTube.com/watch?v=dQw4w9WgXcQ"],
  ])("%s", (said, line) => { expect(p(said)).toBe(line); expect(readLine(line)).toMatchObject({ is: "act" }); });
  it.each(["scroll down to the comments", "scroll down and click the first result", "scroll down 500", "scroll down a", "go back to the inbox", "go up", "go down the list", "open a new tab and search for cats", "open my email from dana", "open the settings", "open it", "open file:///etc/passwd", "open the first link", "open downloads folder", "go to github.com and star the repo", "zoom in on the chart", "next", "undo the last email", "press the like button", "press delete", "press ctrl w", "type hello", "click", "stop", "", "scroll down\n(Do not do it for me.)"])("leaves to the model: %s", (s) => { expect(p(s)).toBeNull(); });
  it("uses keys of a browser only in a browser", () => {
    expect(instant("go back", "explorer.exe")).toBeNull(); expect(instant("close tab", "Code.exe")).toBeNull(); expect(instant("scroll down", "Code.exe")).toBe("scroll 500 500 -5");
    expect(isBrowser("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe")).toBe(true); expect(isBrowser("")).toBe(false);
  });
  it("does the last one again for a while", () => {
    const last = { line: "scroll 500 500 -8", at: 1000 }, at = (s: string, l = last, now = 2000) => instant(s, "", l, now);
    expect(at("again")).toBe("scroll 500 500 -8"); expect(at("more")).toBe("scroll 500 500 -8"); expect(at("a little more")).toBe("scroll 500 500 -4");
    expect(at("more", { line: "key ctrl+tab", at: 1000 })).toBeNull(); expect(at("again", last, 1001 + AGAIN_FOR)).toBeNull(); expect(p("again")).toBeNull();
    const tab = { line: "key ctrl+w", at: 1000 }; expect(instant("again", "chrome.exe", tab, 2000)).toBe("key ctrl+w"); expect(instant("again", "WINWORD.EXE", tab, 2000)).toBeNull();
  });
  it("leaves to the model what is not surely a program", () => {
    for (const t of ["open settings", "open the first email", "open email", "open next slide", "start over", "start timer", "open your profile", "open up"]) expect(instant(t, "chrome.exe"), t).toBeNull();
    for (const t of ["open notepad", "open visual studio code", "launch spotify"]) expect(instant(t, "chrome.exe"), t).toMatch(/^open /);
  });
});
