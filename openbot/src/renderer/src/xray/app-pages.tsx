import { type AppPage, setAppPages } from "@openbot/ui/features/window/app-pages";
import type { XrayPage } from "../../../xray-pages";
import { createSignal } from "solid-js";
import { openXrayPage, xrayAvailable, xrayPage } from "./xray-pages";
import { botsMark, buildMark, followXray } from "./xray-status";

const ICONS: Partial<Record<XrayPage, string>> = {
  home: "M3 11l9-8 9 8v10h-6v-6H9v6H3z",
  opendive: "M4 3l7 17 2.500-7.500L21 10zM14 14l6 6",
  build: "M14 6a4 4 0 0 1 5-3.5L16.5 5 19 7.5 21.5 5A4 4 0 0 1 16 10L7 19a2 2 0 0 1-3-3l9-9",
  machines: "M2 4h20v13H2zM12 17v4M7 21h10",
  phone: "M7 2h10v20H7zM11 18.500h2",
  bots: "M5 5h4v4H5zM15 3h5v5h-5zM14 15h5v5h-5zM9 7h6M8 9l7 7",
  usage: "M4 20V11M10 20V4M16 20v-6M22 20H2",
  publishing: "M12 16V4M7 9l5-5 5 5M4 15v5h16v-5",
  accounts: "M16 21v-2a6 6 0 0 0-12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 5a4 4 0 0 1 0 7m1 2q4 1 4 6",
  auto: "M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z",
  profiles: "M3 5h18v14H3zM3 10h18M6 7.5h1m3 0h1",
  hutch: "M2 4h20v13H2zM12 17v4m-5 0h10M9 8l6 2.500-2.500 1-1 2.500z",
  ai: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
};

function page(id: XrayPage, label: string, mark?: AppPage["mark"]): AppPage {
  return {
    ...(mark ? { mark } : {}),
    id: `xray-${id}`,
    label,
    current: () => xrayPage() === id,
    open: () => openXrayPage(id),
    openWindow: () => void window.xrayHost?.window(id).catch(() => undefined),
    icon: () => (
      <svg
        class="rail-icon xray-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.65"
        stroke-linecap="square"
        aria-hidden="true"
      >
        <path d={ICONS[id]} />
      </svg>
    ),
  };
}

/** Next to OpenDive: it moves while the speech files are downloaded, and asks while they are missing. */
const [diveMark, setDiveMark] = createSignal<"run" | "ask" | undefined>(undefined);
async function followDownloads(): Promise<void> {
  for (;;) {
    const [dive, speech] = await Promise.all([
      window.xrayHost?.dive("state").catch(() => null),
      window.openbot.voice.getModelStatus().catch(() => null),
    ]);
    const missing = dive?.accepted === true && speech !== null && speech.phase !== "ready";
    setDiveMark(speech?.phase === "downloading" ? "run" : missing ? "ask" : undefined);
    if (dive?.accepted && speech?.phase === "ready") return;
    await new Promise((next) => setTimeout(next, speech?.phase === "downloading" ? 2_000 : 10_000));
  }
}

/** Puts X-RAY's own pages into the menus. */
export function addXrayPages(): void {
  if (!xrayAvailable()) return;
  followXray();
  void followDownloads();
  setAppPages({
    first: [page("home", "Home"), page("opendive", "OpenDive", diveMark), page("build", "Build", buildMark)],
    after: [
      page("accounts", "Accounts"),
      page("usage", "Usage"),
      page("publishing", "Dashboard"),
      page("machines", "Machines"),
      page("phone", "Phone"),
    ],
    more: [page("bots", "Agents map", botsMark)],
    marketplace: [],
    settings: [page("ai", "AI apps & services"), page("settings", "First start, live view & folders")],
  });
}
