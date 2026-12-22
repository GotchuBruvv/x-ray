import { expect, it } from "vitest";
import { cleanBuilds } from "../packages/remote/src/builds";

it("sends the phone each limit with how much is used and when it starts again", () => {
  const { limits } = cleanBuilds({ builds: [], limits: [{ agent: "codex", name: "5 hours", used: 140, resetsAt: 5 }] });
  expect(limits).toEqual([{ agent: "codex", name: "5 hours", used: 100, resetsAt: 5 }]);
});
