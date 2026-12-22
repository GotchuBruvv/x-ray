import { expect, it } from "vitest";
import { phoneText } from "@xray/schema";
import { phoneWhen, planWhen } from "../apps/desktop/electron/phone-plan";

it("preserves weekly builds and edits weekday times", () => {
  const week = { every: "week" as const, days: [1, 4], time: "08:00" };
  expect(planWhen(week)).toEqual(week);
  expect(phoneWhen(week)).toEqual({ when: "Every Mon, Thu at 08:00" });
  expect(planWhen({ every: "weekdays", time: "08:00" }, "10:00")).toEqual({ every: "weekdays", time: "10:00" });
  expect(phoneWhen(planWhen(undefined, "09:00")).repeat).toBe("daily");
});

it("keeps the rest of technical messages", () => {
  expect(phoneText('read / write "/Users/a" (~/keys) path=/var/x file:///home/a a@b.net failed'))
    .toBe('read / write "[private]" ([private]) path=[private] [private] [private] failed');
});
