import type { ProcessAction } from "@xray/engine";
import { api } from "./api";
import { SYSTEM } from "./os";

export const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + " MB" : n >= 1e3 ? Math.round(n / 1e3) + " KB" : Math.round(n) + " B";
const RESULT: Record<string, string> = {
  ok: "", partly: "Some parts of it could not be changed.", denied: `${SYSTEM} did not allow that. It may belong to the system or to another user.`,
  refused: "X-RAY will not do that to a program the system needs, or to itself.", gone: "It has already closed.", failed: "That did not work.",
};

/** Asks first when it would stop or freeze something. The question itself is a window of the system, not part of this page. */
export async function act(what: ProcessAction, pid: number, start: number, say: (m: string) => void) {
  const r = await api.processAct(what, pid, start).catch(() => "failed");
  if (r !== "cancelled" && RESULT[r]) say(RESULT[r]);
}
