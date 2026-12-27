import {
  type ChatWindowTarget,
  type DashboardWindowTarget,
  type EmailWindowTarget,
  isPageWindowPage,
  type PageWindowTarget,
} from "@openbot/contracts/ipc";

export function readChatWindowTarget(search: string): ChatWindowTarget | null {
  const query = new URLSearchParams(search);
  const serverId = query.get("server");
  const agentId = query.get("agent");
  if (query.get("window") !== "chat" || !serverId || !agentId) return null;
  return { serverId, agentId };
}

export function readEmailWindowTarget(search: string): EmailWindowTarget | null {
  const query = new URLSearchParams(search);
  const serverId = query.get("server");
  if (query.get("window") !== "email" || !serverId) return null;
  return { serverId };
}

export function readPageWindowTarget(search: string): PageWindowTarget | null {
  const query = new URLSearchParams(search);
  const serverId = query.get("server");
  const page = query.get("page");
  if (query.get("window") !== "page" || !serverId || !isPageWindowPage(page)) return null;
  return { serverId, page, section: query.get("section") ?? undefined };
}

export function readDashboardWindowTarget(search: string): DashboardWindowTarget | null {
  const query = new URLSearchParams(search);
  const serverId = query.get("server");
  if (query.get("window") !== "dashboard" || !serverId) return null;
  return { serverId };
}
