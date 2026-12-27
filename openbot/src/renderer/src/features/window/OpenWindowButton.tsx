import { AppWindow, IconButton } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { Show } from "solid-js";
import { usePageWindows } from "./page-windows";

/** In the strip at the top of the window, for whatever page shows below it. */
export function OpenWindowButton() {
  const { t } = useText();
  const windows = usePageWindows();
  return (
    <Show when={windows.current()}>
      {(open) => (
        <IconButton
          class="xray-own-window"
          variant="ghost"
          label={t("sidebar.agentMenu.openWindow")}
          onClick={() => open()()}
        >
          <AppWindow />
        </IconButton>
      )}
    </Show>
  );
}
