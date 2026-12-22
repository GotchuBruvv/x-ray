import { type AppPage, setAppPages } from "@openbot/ui/features/window/app-pages";
import type { XrayPage } from "../../../xray-pages";
import { openXrayPage, xrayAvailable, xrayPage } from "./xray-pages";
import { botsMark, buildMark, followXray } from "./xray-status";

const ICONS: Partial<Record<XrayPage, string>> = {
  home: "M3 11l9-8 9 8v10h-6v-6H9v6H3z",
  build: "M14 6a4 4 0 0 1 5-3.5L16.5 5 19 7.5 21.5 5A4 4 0 0 1 16 10L7 19a2 2 0 0 1-3-3l9-9",
  manager: "M11 2h2v4h2v2h6v2h-2v2h-2v2h1v6h-3v-2h-2v-1h-2v1H9v2H6v-6h1v-2H5v-2H3V8h6V6h2z",
  phone: "M7 2h10v20H7zM11 18.500h2",
  bots: "M5 5h4v4H5zM15 3h5v5h-5zM14 15h5v5h-5zM9 7h6M8 9l7 7",
  usage: "M4 20V11M10 20V4M16 20v-6M22 20H2",
  pc: "M3 4h18v12H3zM8 20h8M12 16v4",
  accounts: "M16 21v-2a6 6 0 0 0-12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 5a4 4 0 0 1 0 7m1 2q4 1 4 6",
  auto: "M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z",
  profiles: "M3 5h18v14H3zM3 10h18M6 7.5h1m3 0h1",
  hutch: "M2 4h20v13H2zM12 17v4m-5 0h10M9 8l6 2.500-2.500 1-1 2.500z",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
};

function page(id: XrayPage, label: string, mark?: AppPage["mark"]): AppPage {
  return {
    ...(mark ? { mark } : {}),
    id: `xray-${id}`,
    label,
    current: () => xrayPage() === id,
    open: () => openXrayPage(id),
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

/** Puts X-RAY's own pages into the menus. */
export function addXrayPages(): void {
  if (!xrayAvailable()) return;
  followXray();
  setAppPages({
    first: [page("home", "Home"), page("manager", "Build Manager", buildMark), page("build", "Build", buildMark), page("bots", "Bots at work", botsMark)],
    after: [page("usage", "Usage"), page("pc", "Whole PC"), page("phone", "Phone")],
    marketplace: [
      page("accounts", "Accounts"),
      page("auto", "Automatic setup"),
      page("profiles", "Browser profiles"),
      page("hutch", "Browser automation"),
    ],
    settings: [page("settings", "Live view, Hutch & folders")],
  });
}
