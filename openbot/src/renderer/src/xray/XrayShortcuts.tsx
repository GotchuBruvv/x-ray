import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Kbd,
  SettingsSection,
} from "@openbot/ui";
import { For, Show } from "solid-js";
import { shortcutEnvironment } from "../keyboard-shortcut-preference";
import { xrayAvailable } from "./xray-pages";

interface Shortcut {
  title: string;
  about?: string;
  /** Each part is one key. Without modifiers between them they are pressed one after the other. */
  keys: readonly string[];
}

/** The shortcuts of X-RAY's own pages. They are fixed. Keep them the same as in OpenDive (xray-host.ts), App.tsx, BuildPane.tsx and ChangesPanel.tsx. */
function groups(platform: string): readonly { title: string; rows: readonly Shortcut[] }[] {
  const main = platform === "darwin" ? "⌘" : "Ctrl";
  return [
    ...(platform === "win32"
      ? [
          {
            title: "OpenDive",
            rows: [
              {
                title: "Talk to your computer",
                about: "In any app, once OpenDive is switched on.",
                keys: ["Ctrl", "Alt", "Space"],
              },
              { title: "Stop OpenDive", about: "Twice, one after the other.", keys: ["Esc", "Esc"] },
            ],
          },
        ]
      : []),
    {
      title: "Home, Build and the other pages of X-RAY",
      rows: [
        { title: "Search pages and actions", keys: [main, "K"] },
        { title: "Home, OpenDive, Build, Usage, Accounts", about: "While you are not typing.", keys: ["1", "–", "5"] },
        {
          title: "Automatic setup, Browser profiles, Browser automation, Connectors",
          about: "While you are not typing.",
          keys: ["6", "–", "9"],
        },
        { title: "Fit the map into the window", keys: ["F"] },
        { title: "Go back to live on the map", keys: ["L"] },
        { title: "Rename a build tab", about: "Go to the tab with the Tab key or a click first.", keys: ["F2"] },
        { title: "Close a build tab", about: "Go to the tab with the Tab key or a click first.", keys: ["Delete"] },
        { title: "Copy what is marked in a terminal", keys: ["Ctrl", "C"] },
        { title: "Save a comment in Changes", keys: [main, "Enter"] },
      ],
    },
  ];
}

export function XrayShortcuts() {
  return (
    <Show when={xrayAvailable()}>
      <For each={groups(shortcutEnvironment().platform)}>
        {(group) => (
          <SettingsSection title={group.title}>
            <ItemGroup class="settings-modal-card">
              <For each={group.rows}>
                {(row) => (
                  <Item class="settings-modal-row">
                    <ItemContent>
                      <ItemTitle>{row.title}</ItemTitle>
                      <Show when={row.about}>{(about) => <ItemDescription>{about()}</ItemDescription>}</Show>
                    </ItemContent>
                    <ItemActions>
                      <span class="keyboard-shortcut-fixed">
                        <For each={row.keys}>{(key) => (key === "–" ? <span>–</span> : <Kbd>{key}</Kbd>)}</For>
                      </span>
                    </ItemActions>
                  </Item>
                )}
              </For>
            </ItemGroup>
          </SettingsSection>
        )}
      </For>
    </Show>
  );
}
