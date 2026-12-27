import type { PageWindowPage } from "@openbot/contracts/ipc";
import { appPort } from "../../app-port";
import { usePlatform } from "../../platform";
import { xrayAvailable, xrayPage } from "../../xray/xray-pages";
import { useAgents } from "../agents/agents-context";
import { useServerSettings } from "../servers/server-settings";
import { useServers } from "../servers/servers-context";
import { useWindowPage, type WindowPage } from "./window-page-context";

const PAGES: Partial<Record<WindowPage, PageWindowPage>> = {
  tasks: "tasks",
  schedule: "schedule",
  workflows: "workflows",
  usage: "usage",
  library: "library",
  crm: "crm",
  marketplace: "marketplace",
  settings: "settings",
  "server-settings": "server-settings",
};

/** What opens a page in a window of its own. Undefined where that page has none, and in a window that is one already. */
export function usePageWindows() {
  const platform = usePlatform();
  const windowPage = useWindowPage();
  const { activeServer } = useServers();
  const { activeAgent } = useAgents();
  const { serverSettingsShownSection, serverSettingsTarget } = useServerSettings();

  function open(page: WindowPage | "providers", server = activeServer()?.id): (() => void) | undefined {
    if (!platform.appInfo() || platform.secondaryWindow) return undefined;
    if (page === "xray") {
      const own = xrayPage();
      if (!own || !xrayAvailable()) return undefined;
      return () => void window.xrayHost?.window(own).catch(() => undefined);
    }
    const serverId = server;
    if (!serverId) return undefined;
    if (page === "agents") {
      const agentId = activeAgent()?.id;
      return agentId ? () => void appPort().openChatWindow({ serverId, agentId }) : undefined;
    }
    if (page === "email") return () => void appPort().openEmailWindow({ serverId });
    if (page === "dashboard") return () => void appPort().openDashboardWindow({ serverId });
    const target = page === "providers" ? page : PAGES[page];
    const section = page === "server-settings" ? (serverSettingsShownSection() ?? undefined) : undefined;
    return target ? () => void appPort().openPageWindow({ serverId, page: target, section }) : undefined;
  }

  const current = () => {
    const page = windowPage.page();
    if (page !== "server-settings") return open(page);
    return open(serverSettingsShownSection() === "providers" ? "providers" : page, serverSettingsTarget()?.id);
  };
  return { open, current };
}
