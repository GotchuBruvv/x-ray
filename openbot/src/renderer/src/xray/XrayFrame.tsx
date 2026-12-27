import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { isXrayPage } from "../../../xray-pages";
import { useServerSettings } from "../features/servers/server-settings";
import { useServers } from "../features/servers/servers-context";
import { useSettings } from "../features/settings/settings-context";
import { useWindowPage } from "../features/window/window-page-context";
import { useNavigation } from "../navigation";
import { currentXrayTheme, XrayEmbed } from "./XrayEmbed";
import { openXrayPage, xrayPage } from "./xray-pages";

/**
 * X-RAY's pages. The frame stays once it is open, because a build and its terminals go on in it while another page shows.
 */
export function XrayFrame() {
  const windowPage = useWindowPage();
  const { selectAgent } = useNavigation();
  const settings = useSettings();
  const serverSettings = useServerSettings();
  const { activeServerId } = useServers();
  const [opened, setOpened] = createSignal(false);

  createEffect(xrayPage, (page) => {
    if (page) setOpened(true);
  });

  onSettled(() => {
    const host = window.xrayHost;
    if (!host) return;
    const theme = new MutationObserver(() => void host.setTheme(currentXrayTheme()).catch(() => undefined));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-openbot-color-scheme"] });
    const stop = host.onNavigate((page) => {
      if (isXrayPage(page) && page !== "settings" && !page.startsWith("setup-")) {
        openXrayPage(page);
        return;
      }
      if (page.startsWith("chat:")) {
        windowPage.showAgents();
        selectAgent(page.slice(5));
      } else if (page === "chat") windowPage.showAgents();
      else if (page === "schedule") windowPage.openSchedule(null);
      else if (page === "connectors") {
        windowPage.leavePricing();
        settings.setSkillsMarketplaceOpen(true);
      } else if (page === "ai-providers") {
        const serverId = activeServerId();
        windowPage.leavePricing();
        if (serverId) serverSettings.openServerSettings(serverId, null, "providers");
      } else if (page === "settings") openXrayPage("settings");
    });
    return () => {
      theme.disconnect();
      stop();
    };
  });
  return (
    <div class="conversation-panel window-page xray-frame" data-shown={xrayPage() ? "" : undefined} aria-hidden={xrayPage() ? undefined : "true"}>
      <Show when={opened()}>
        <XrayEmbed page={xrayPage() ?? undefined} />
      </Show>
    </div>
  );
}
