/**
 * Plain-language description of a network destination, worked out offline. X-RAY never contacts the address or a lookup service.
 * An IP only tells you who runs the network, not which site or page was used, and the text says so.
 */
export interface Destination { owner: string; about: string; basis: "hostname" | "address range" | "local" }

// Ranges checked against the ARIN, RIPE and APNIC registries on 2026-12-21.
const V6: [string, number, string][] = [
  ["2607:6bc0::", 32, "Anthropic"], ["2600:1900::", 28, "Google Cloud"], ["2001:4860::", 32, "Google"], ["2404:6800::", 32, "Google"],
  ["2606:4700::", 32, "Cloudflare"], ["2a04:4e42::", 32, "Fastly"],
];
const V4: [string, number, string][] = [
  ["160.79.104.0", 21, "Anthropic"], ["142.250.0.0", 15, "Google"], ["104.16.0.0", 12, "Cloudflare"], ["172.64.0.0", 13, "Cloudflare"],
  ["64.239.109.0", 24, "Vercel"], ["20.192.0.0", 10, "Microsoft"], ["140.82.112.0", 20, "GitHub"], ["185.199.108.0", 22, "GitHub"], ["151.101.0.0", 16, "Fastly"],
];
const NETWORK_ABOUT: Record<string, string> = {
  Anthropic: "Anthropic's network, which serves Claude",
  Google: "Google's network, used by Gemini and other Google services",
  "Google Cloud": "a service hosted on Google Cloud",
  Cloudflare: "Cloudflare, which sits in front of many sites, so the site itself is unknown",
  Fastly: "Fastly, which sits in front of many sites, so the site itself is unknown",
  Vercel: "a site or service hosted on Vercel",
  Microsoft: "Microsoft's network (Azure and Microsoft services)",
  GitHub: "GitHub: repositories, downloads or its API",
};
const HOST: [string, string, string][] = [
  ["api.anthropic.com", "Anthropic", "Claude's API: requests to the model"], ["claude.ai", "Anthropic", "the Claude app and account service"],
  ["api.openai.com", "OpenAI", "OpenAI's API: requests to the model"], ["chatgpt.com", "OpenAI", "the ChatGPT and Codex service"],
  ["generativelanguage.googleapis.com", "Google", "the Gemini API: requests to the model"],
  ["registry.npmjs.org", "npm", "the npm registry, where JavaScript packages are downloaded"], ["pypi.org", "PyPI", "the Python package index"],
  ["files.pythonhosted.org", "PyPI", "Python package downloads"], ["crates.io", "crates.io", "the Rust package registry"],
  ["raw.githubusercontent.com", "GitHub", "raw files from GitHub repositories"], ["api.github.com", "GitHub", "GitHub's API"],
  ["github.com", "GitHub", "code repositories, issues and releases"], ["stackoverflow.com", "Stack Overflow", "programming questions and answers"],
  ["developer.mozilla.org", "MDN", "web platform documentation"], ["nodejs.org", "Node.js", "Node.js documentation and downloads"],
];

function bits(ip: string): string | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const p = ip.split(".").map(Number);
    return p.some((x) => x > 255) ? null : p.map((x) => x.toString(2).padStart(8, "0")).join("");
  }
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(":")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const [a, b] = halves.map((h) => (h ? h.split(":") : []));
  const fill = 8 - a.length - (b?.length ?? 0);
  if (halves.length === 1 ? fill !== 0 : fill < 0) return null;
  const parts = [...a, ...Array<string>(fill).fill("0"), ...(b ?? [])];
  return parts.some((x) => x.length > 4 || !x) ? null : parts.map((x) => parseInt(x, 16).toString(2).padStart(16, "0")).join("");
}

/** Accepts "1.2.3.4:443", "[2001:db8::1]:443", the older unbracketed "2001:db8::1:443", or a hostname. */
export function describeDestination(address: string, port?: number | null): Destination | null {
  let host = address.replace(/ \(loopback\)$/, "").trim();
  const bracket = /^\[([^\]]+)\]/.exec(host);
  if (bracket) host = bracket[1];
  else if (port != null && host.endsWith(`:${port}`)) host = host.slice(0, -`:${port}`.length);
  else if (/^[^:]+:\d+$/.test(host)) host = host.replace(/:\d+$/, "");
  host = host.toLowerCase();
  if (host === "localhost" || host === "::1" || host.startsWith("127.")) return { owner: "This computer", about: "another program on this computer; nothing left the machine", basis: "local" };
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:)/.test(host)) return { owner: "Local network", about: "a device on your own network", basis: "local" };
  const b = bits(host);
  if (b) {
    for (const [net, len, owner] of b.length === 32 ? V4 : V6) if (bits(net)!.slice(0, len) === b.slice(0, len)) return { owner, about: NETWORK_ABOUT[owner], basis: "address range" };
    return null;
  }
  for (const [name, owner, about] of HOST) if (host === name || host.endsWith(`.${name}`)) return { owner, about, basis: "hostname" };
  return null;
}
