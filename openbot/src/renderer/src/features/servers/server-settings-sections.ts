import type { ServerSettingsSection } from "./ServerSettingsModal";

/** Apart from the dialog itself, which loads only when somebody opens it. */
const SECTIONS = {
  general: true,
  personality: true,
  agents: true,
  memory: true,
  vault: true,
  members: true,
  roles: true,
  "openbot-mcp": true,
  audit: true,
  desktop: true,
  storage: true,
  "google-apps": true,
  sites: true,
  providers: true,
  updates: true,
  import: true,
  transfer: true,
  routines: true,
  "browser-profiles": true,
  experimental: true,
} as const satisfies Record<ServerSettingsSection, true>;

export function isServerSettingsSection(value: string | undefined): value is ServerSettingsSection {
  return value !== undefined && Object.hasOwn(SECTIONS, value);
}
