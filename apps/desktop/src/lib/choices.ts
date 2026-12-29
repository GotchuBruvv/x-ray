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
/** What a choice begins with. A service needs a model, because without one OpenCode takes a free one of its own. */
export const choiceModel = (c: Choice, models: Models) => c.service ? firstModel(c.service, models.opencode) : "";
export const choiceSeat = (c: Choice): Seat => ({ agent: c.agent, ...(c.profile ? { profile: c.profile } : {}) });
