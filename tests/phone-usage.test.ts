import { expect, it } from "vitest";
import { cleanBuilds } from "../packages/remote/src/builds";
import { phoneBuilds } from "../apps/desktop/electron/phoneBuilds.ts";

it("sends the phone each limit with how much is used and when it starts again", () => {
  const { limits } = cleanBuilds({ builds: [], limits: [{ agent: "codex", name: "5 hours", used: 140, resetsAt: 5 }] });
  expect(limits).toEqual([{ agent: "codex", name: "5 hours", used: 100, resetsAt: 5 }]);
  // a second sign-in is a row of its own, and its name is not taken for an account
  expect(cleanBuilds(phoneBuilds([], [{ agent: "claude-code", profile: "claude2", name: "This week", used: 25, resetsAt: 9, seenAt: 1 }])).limits).toEqual([{ agent: "claude-code:claude2", name: "This week", used: 25, resetsAt: 9 }]);
});
