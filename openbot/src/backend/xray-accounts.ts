import type { Session, WebContents } from "electron";

export const personalWindows = new WeakSet<WebContents>();

export interface Site {
  name: string;
  url: string;
  domains: string[];
  cookies: string[];
}
function site(name: string, host: string, domains: string, cookies = ""): Site {
  return { name, url: "https://" + host + "/", domains: domains.split(" "), cookies: cookies.split(" ").filter(Boolean) };
}
export const sites = [
  site("WhatsApp", "web.whatsapp.com", "whatsapp.com"),
  site("Instagram", "www.instagram.com", "instagram.com", "sessionid"),
  site("Reddit", "www.reddit.com", "reddit.com", "reddit_session token_v2"),
  site("X", "x.com", "x.com twitter.com", "auth_token"),
  site("Gmail", "mail.google.com", "mail.google.com", "SID __Secure-1PSID __Secure-3PSID"),
  site("Facebook", "www.facebook.com", "facebook.com messenger.com", "c_user"),
  site("Threads", "www.threads.com", "threads.com threads.net", "sessionid"),
  site("LinkedIn", "www.linkedin.com", "linkedin.com", "li_at"),
  site("TikTok", "www.tiktok.com", "tiktok.com", "sessionid sessionid_ss"),
  site("YouTube", "www.youtube.com", "youtube.com youtu.be", "SID __Secure-1PSID __Secure-3PSID"),
  site("Telegram", "web.telegram.org", "telegram.org"),
  site("Discord", "discord.com/app", "discord.com discordapp.com"),
  site("Pinterest", "www.pinterest.com", "pinterest.com"),
  site("Outlook", "outlook.live.com/mail", "outlook.live.com outlook.office.com outlook.office365.com", "RPSSecAuth RPSAuth OpenIdConnect.token.v1"),
];

export function website(name: string, address: string): Site {
  const url = new URL(address);
  if (!/^[\p{L}\p{N} ._-]{1,48}$/u.test(name.trim()) || url.protocol !== "https:" ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/" || url.port ||
      !url.hostname.includes(".") || url.hostname.endsWith(".") || /^[\d.]+$/.test(url.hostname))
    throw new Error("Use a website name and an HTTPS home address.");
  return site(name.trim(), url.hostname, url.hostname.replace(/^www\./, ""));
}

export function matches(host: string, domain: string) {
  return host === domain || host.endsWith("." + domain);
}

export function denied(url: string, all: Site[], allowed: Set<string>) {
  let host: string;
  try {
    const parsed = new URL(url);
    host = (parsed.protocol === "blob:" ? new URL(parsed.origin) : parsed).hostname.replace(/\.$/, "");
  } catch { return false; }
  return all.some((s) => !allowed.has(s.url) && s.domains.some((domain) => matches(host, domain)));
}

export function stateOf(s: Site, names?: { host: string; name: string }[]) {
  if (!names || !s.cookies.length) return "Unknown";
  const hosts = [new URL(s.url).hostname, ...s.domains];
  return names.some(({ host, name }) => s.cookies.includes(name) &&
    hosts.some((h) => host.startsWith(".") ? matches(h, host.slice(1)) : h === host))
    ? "Signed in" : "Not signed in";
}

export type Account = Pick<Site, "name" | "url"> & { state: string; allowed: boolean; profile: string };
export function forBot(rows: Account[]) {
  return rows.filter((row) => row.allowed).map(({ profile, name, url, state }) => ({ profile, name, url, state }));
}

interface Accounts {
  request(input: unknown): Promise<unknown>;
  list(agent: string): Promise<Account[]>;
  /** Puts a chat on another account profile. Returns what is wrong, or null. */
  use(agent: string, thread: string, profile: string): string | null;
  blocked(session: Session, url: string): boolean;
}
export let accounts: Accounts | undefined;
export function connectAccounts(service: Accounts) {
  accounts = service;
}
