import { firstModel, modelsOf, serviceName, serviceOf, servicesIn } from "@xray/schema";
import { seatFrom, seatOf, type Seat } from "../../../../packages/engine/src/seat";
import { seatName } from "../../../../packages/engine/src/team";
import { brandOf } from "./logos";

/**
 * Who can be chosen for work: an app, one of its profiles, or a service such as DeepInfra that runs through OpenCode. For a
 * build, a service is OpenCode with a model of that service; only the pages show it as somebody of its own.
 */
export type Choice = Seat & { service?: string };
type Model = { id: string; name: string };
type Models = Record<string, Model[]>;

export const choiceOf = (w: Seat & { model: string }): Choice => {
  const service = w.profile ? "" : serviceOf(w.agent, w.model);
  return { agent: w.agent, ...(w.profile ? { profile: w.profile } : {}), ...(service ? { service } : {}) };
};
/** One word for a choice: "codex", "claude-code:claude2", "opencode/deepinfra". */
export const choiceKey = (c: Choice) => c.service ? `${seatOf(c)}/${c.service}` : seatOf(c);
export const choiceFrom = (key: string): Choice => { const at = key.indexOf("/"); return at < 0 ? seatFrom(key) : { ...seatFrom(key.slice(0, at)), service: key.slice(at + 1) }; };
export const choiceName = (c: Choice, name: (s: Seat) => string = seatName) => c.service ? serviceName(c.service) : name(c);
export const choiceBrand = (c: Choice) => (c.service && brandOf(c.service)) || c.agent;

/** The apps with their profiles, and after OpenCode every service that is connected there. What is `used` stays in the list also when its service is gone. */
export function choices(seats: Seat[], models: Models, used: (Seat & { model: string })[] = []): Choice[] {
  const services = [...new Set([...servicesIn(models.opencode), ...used.map((w) => choiceOf(w).service ?? "").filter(Boolean)])];
  return seats.flatMap((s): Choice[] => s.agent === "opencode" && !s.profile ? [s, ...services.map((service) => ({ ...s, service }))] : [s]);
}
/** The models of a choice. A second profile of OpenCode has keys of its own, which X-RAY does not know: there every model is offered. */
export const choiceModels = (c: Choice, models: Models): Model[] => c.agent === "opencode" && !c.profile ? modelsOf(c.service ?? "", models.opencode) : models[c.agent] ?? [];
/** The model that was last chosen for each choice, so that it is still there after somebody else was looked at. */
const KEY = "choice.models.v1";
type Box = Pick<Storage, "getItem" | "setItem">;
const picked = (box?: Box): Record<string, unknown> => { try { const x: unknown = JSON.parse((box ?? localStorage).getItem(KEY) ?? "null"); return x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {}; } catch { return {}; } };
export function keepModel(c: Choice, model: string, box?: Box): void {
  if (c.service && !model) return; // a service always needs one
  try { (box ?? localStorage).setItem(KEY, JSON.stringify({ ...picked(box), [choiceKey(c)]: model })); } catch { /* full or not allowed: it then begins with the usual one */ }
}
/** What a choice begins with: the model it `had` in this form, or else the one that was last chosen for it, while that is still offered. A service needs a model, because without one OpenCode takes a free one of its own. */
export function choiceModel(c: Choice, models: Models, had?: string, box?: Box): string {
  const last = had ?? picked(box)[choiceKey(c)], offered = choiceModels(c, models);
  if (typeof last === "string" && last && (!models[c.agent]?.length || offered.some((m) => m.id === last))) return last;
  return c.service ? firstModel(c.service, models.opencode) : "";
}
export const choiceSeat = (c: Choice): Seat => ({ agent: c.agent, ...(c.profile ? { profile: c.profile } : {}) });
