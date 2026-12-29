import { expect, it, vi } from "vitest";
vi.mock("../apps/desktop/src/lib/api", () => ({ api: {}, hasBridge: false }));
import { firstModel, serviceOf, servicesIn, shareOut } from "@xray/schema";
import { choiceBrand, choiceFrom, choiceKey, choiceModel, choiceModels, choiceName, choiceOf, choices, choiceSeat, keepModel } from "../apps/desktop/src/lib/choices";

const ids = (...l: string[]) => l.map((id) => ({ id, name: id }));
const models = { codex: ids("gpt-6"), opencode: ids("commandcode/claude-opus-5-5", "commandcode/deepseek/deepseek-v4-flash", "commandcode/deepseek/deepseek-v4-pro", "deepinfra/deepseek-ai/DeepSeek-V3.2", "deepinfra/deepseek-ai/DeepSeek-V4-Pro", "deepinfra/zai-org/GLM-5.4", "opencode/deepseek-v4.1-flash-free") };
const seats = [{ agent: "codex" as const }, { agent: "opencode" as const }, { agent: "opencode" as const, profile: "work" }];

it("offers DeepInfra and Command Code as leads of their own once their keys are in OpenCode", () => {
  const all = choices(seats, models);
  expect(all.map(choiceKey)).toEqual(["codex", "opencode", "opencode/commandcode", "opencode/deepinfra", "opencode:work"]);
  expect(all.map((c) => choiceName(c))).toEqual(["Codex", "OpenCode", "Command Code", "DeepInfra", "OpenCode work"]);
  expect(all.map(choiceBrand)).toEqual(["codex", "opencode", "commandcode", "deepinfra", "opencode"]);
  expect(all.map((c) => choiceFrom(choiceKey(c)))).toEqual(all);
  expect(choices(seats, { opencode: ids("opencode/x-free") }).map(choiceKey)).toEqual(["codex", "opencode", "opencode:work"]);
  expect(choices(seats, {}).map(choiceKey)).toEqual(["codex", "opencode", "opencode:work"]);
});

it("starts a service with a model of that service, and never sends the service as part of the seat", () => {
  const c = choiceFrom("opencode/deepinfra"), model = choiceModel(c, models);
  expect(model).toBe("deepinfra/deepseek-ai/DeepSeek-V4-Pro");
  expect({ ...choiceSeat(c), model }).toEqual({ agent: "opencode", model });
  expect(choiceOf({ agent: "opencode", model })).toEqual(c);
  expect(choiceModel(choiceFrom("opencode"), models)).toBe("");
  expect(choiceModels(c, models)).toHaveLength(3); expect(choiceModels(choiceFrom("opencode"), models)).toEqual(ids("opencode/deepseek-v4.1-flash-free"));
  expect(choiceModels(choiceFrom("opencode:work"), models)).toHaveLength(7);
  expect(choiceOf({ agent: "opencode", profile: "work", model })).toEqual({ agent: "opencode", profile: "work" });
});

it("keeps a remembered lead in the list before the models are known, and after its key is gone", () => {
  expect(choices(seats, {}, [{ agent: "opencode", model: "deepinfra/x" }]).map(choiceKey)).toContain("opencode/deepinfra");
});

it("takes the newest good model, and the first one when it knows none", () => {
  expect(firstModel("commandcode", models.opencode)).toBe("commandcode/deepseek/deepseek-v4-pro");
  expect(firstModel("anthropic", ids("anthropic/claude-opus-5", "anthropic/claude-sonnet-4-5-20250929", "anthropic/claude-sonnet-5-5"))).toBe("anthropic/claude-sonnet-5-5");
  expect(firstModel("local", ids("local/one", "local/two"))).toBe("local/one"); expect(firstModel("none", [])).toBe("");
});

it("knows whose model it is, and lets no service push another one out", () => {
  expect(serviceOf("codex", "openai/gpt")).toBe(""); expect(serviceOf("opencode", "opencode/a")).toBe(""); expect(serviceOf("opencode")).toBe("");
  const many = [...Array.from({ length: 300 }, (_, i) => ({ id: `openrouter/m${i}` })), { id: "xai/grok" }, { id: "opencode/a-free" }], cut = shareOut(many, 150);
  expect(cut).toHaveLength(150); expect(servicesIn(cut)).toEqual(["openrouter", "xai"]); expect(cut.at(-1)!.id).toBe("opencode/a-free");
  expect(shareOut(many, 999)).toEqual(many); expect(shareOut([], 5)).toEqual([]);
});

it("comes back to the model that was chosen for each lead, after another one was looked at", () => {
  const kept = new Map<string, string>(), box = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const infra = choiceFrom("opencode/deepinfra"), command = choiceFrom("opencode/commandcode"), codex = choiceFrom("codex");
  expect(choiceModel(infra, models, undefined, box)).toBe("deepinfra/deepseek-ai/DeepSeek-V4-Pro");
  keepModel(infra, "deepinfra/zai-org/GLM-5.4", box); keepModel(command, "commandcode/claude-opus-5-5", box); keepModel(codex, "gpt-6", box);
  expect([infra, command, codex].map((c) => choiceModel(c, models, undefined, box))).toEqual(["deepinfra/zai-org/GLM-5.4", "commandcode/claude-opus-5-5", "gpt-6"]);
  expect(choiceModel(infra, {}, undefined, box)).toBe("deepinfra/zai-org/GLM-5.4"); // the list is not there yet
  expect(choiceModel(choiceFrom("opencode"), models, undefined, box)).toBe(""); expect(choiceModel(choiceFrom("opencode:work"), models, undefined, box)).toBe("");
  keepModel(infra, "", box); expect(choiceModel(infra, models, undefined, box)).toBe("deepinfra/zai-org/GLM-5.4"); // a service is never without one
  keepModel(codex, "", box); expect(choiceModel(codex, models, undefined, box)).toBe(""); // its usual model again
  keepModel(infra, "deepinfra/gone", box); expect(choiceModel(infra, models, undefined, box)).toBe("deepinfra/deepseek-ai/DeepSeek-V4-Pro");
  keepModel(codex, "gpt-6", box); expect(choiceModel(codex, models, "", box)).toBe(""); // what it had in this form comes first
  expect(choiceModel(command, models, "commandcode/deepseek/deepseek-v4-flash", box)).toBe("commandcode/deepseek/deepseek-v4-flash");
  expect(choiceModel(command, models, "commandcode/gone", box)).toBe("commandcode/deepseek/deepseek-v4-pro");
  expect(choiceModel(choiceFrom("opencode"), { opencode: ids("deepinfra/a") }, "opencode/x-free", box)).toBe(""); // known, and not among them
  for (const bad of ["{", "[]", "null", '{"opencode/deepinfra":5}']) { kept.set("choice.models.v1", bad); expect(choiceModel(infra, models, undefined, box)).toBe("deepinfra/deepseek-ai/DeepSeek-V4-Pro"); }
});
