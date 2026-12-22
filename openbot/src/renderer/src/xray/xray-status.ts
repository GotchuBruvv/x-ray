import { toast } from "@openbot/ui";
import { createSignal } from "solid-js";
import type { XrayStatus } from "../../../xray-pages";
import { openXrayPage, xrayPage } from "./xray-pages";

const [xrayStatus, setXrayStatus] = createSignal<XrayStatus>({ builds: [], planned: [], bots: [] });
/** What goes on in Build, for the menu, the schedule and the notices on other pages. */
export { xrayStatus };

export function buildMark(): "ask" | "run" | undefined {
  const { builds } = xrayStatus();
  if (builds.some((build) => build.state === "asking")) return "ask";
  return builds.length > 0 ? "run" : undefined;
}

export const botsMark = (): "run" | undefined => (xrayStatus().bots.length > 0 ? "run" : undefined);

const NEWS = {
  done: (title: string) => `${title} says the goal is reached.`,
  blocked: (title: string) => `${title} did what it could. The rest needs you.`,
  stuck: (title: string) => `${title} is stuck.`,
  switched: (title: string, to?: string | null) =>
    to ? `${title} used up its limit. ${to} carries on.` : `${title} used up its limit. The build waits.`,
} as const;

export function followXray(): void {
  void window.xrayHost
    ?.status()
    .then((status) => status && setXrayStatus(status))
    .catch(() => undefined);
  window.xrayHost?.onStatus((status) => {
    setXrayStatus(status);
    // Build itself shows the same news, so only the other pages need a notice
    if (status.news && !["build", "manager"].includes(xrayPage() ?? ""))
      toast(NEWS[status.news.what](status.news.title, status.news.to), {
        action: { label: "Open Build", onClick: () => openXrayPage("build") },
      });
  });
}
