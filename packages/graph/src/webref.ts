/**
 * Plain-language description of a network destination, worked out offline. X-RAY never contacts the address or a lookup service.
 * An IP only tells you who runs the network, not which site or page was used, and the text says so.
 */
import { OWNERS } from "./owners.ts";

export interface Destination { owner: string; about: string; basis: "hostname" | "address range" | "local" }

const NETWORK_ABOUT: Record<string, string> = {
  Anthropic: "Anthropic's network, which serves Claude",
  Google: "Google's network, used by Gemini and other Google services",
  "Google Cloud": "a service hosted on Google Cloud",
  Cloudflare: "Cloudflare, which sits in front of many sites, so the site itself is unknown",
  Fastly: "Fastly, which sits in front of many sites, so the site itself is unknown",
  Vercel: "a site or service hosted on Vercel",
  Microsoft: "Microsoft's network (Azure and Microsoft services)",
  GitHub: "GitHub: repositories, downloads or its API",
  Amazon: "a site or service hosted on Amazon Web Services",
  Akamai: "Akamai, which delivers files for many sites, so the site itself is unknown",
  Meta: "Meta's network: Facebook, Instagram and WhatsApp",
  Apple: "Apple's network",
  Dropbox: "Dropbox file sync",
  Valve: "Valve's network, used by Steam",
};
const HOST: [string, string, string][] = [
  ["api.anthropic.com", "Anthropic", "Claude's API: requests to the model"], ["claude.ai", "Anthropic", "the Claude app and account service"],
  ["api.openai.com", "OpenAI", "OpenAI's API: requests to the model"], ["chatgpt.com", "OpenAI", "the ChatGPT and Codex service"],
  ["generativelanguage.googleapis.com", "Google", "the Gemini API: requests to the model"],
  ["registry.npmjs.org", "npm", "the npm registry, where JavaScript packages are downloaded"], ["pypi.org", "PyPI", "the Python package index"],
  ["files.pythonhosted.org", "PyPI", "Python package downloads"], ["crates.io", "crates.io", "the Rust package registry"],
  ["raw.githubusercontent.com", "GitHub", "raw files from GitHub repositories"], ["api.github.com", "GitHub", "GitHub's API"],
  ["github.com", "GitHub", "code repositories, issues and releases"], ["stackoverflow.com", "Stack Overflow", "programming questions and answers"],
  ["chat.openai.com", "OpenAI", "ChatGPT"], ["openai.com", "OpenAI", "an OpenAI site or service"], ["anthropic.com", "Anthropic", "an Anthropic site or service"],
  ["googlevideo.com", "YouTube", "YouTube video"], ["youtube.com", "YouTube", "YouTube"], ["ytimg.com", "YouTube", "YouTube pictures"],
  ["safebrowsing.googleapis.com", "Google", "Chrome's check for dangerous sites"], ["update.googleapis.com", "Google", "Chrome updates"],
  ["googleapis.com", "Google", "a Google service"], ["gstatic.com", "Google", "files for Google sites"], ["google.com", "Google", "Google"], ["doubleclick.net", "Google", "Google ads"], ["google-analytics.com", "Google", "Google's visitor statistics"], ["googleusercontent.com", "Google", "files stored with Google"],
  ["windowsupdate.com", "Microsoft", "Windows updates"], ["data.microsoft.com", "Microsoft", "Windows usage data sent to Microsoft"], ["office.com", "Microsoft", "Microsoft 365"], ["office365.com", "Microsoft", "Microsoft 365"], ["live.com", "Microsoft", "Microsoft account"], ["microsoftonline.com", "Microsoft", "Microsoft sign-in"], ["visualstudio.com", "Microsoft", "Visual Studio and VS Code"], ["msftconnecttest.com", "Microsoft", "Windows checking that the internet works"], ["bing.com", "Microsoft", "Bing"], ["windows.com", "Microsoft", "a Windows service"], ["microsoft.com", "Microsoft", "a Microsoft service"], ["azure.com", "Microsoft", "a service on Microsoft Azure"], ["windows.net", "Microsoft", "a service on Microsoft Azure"],
  ["facebook.com", "Meta", "Facebook"], ["instagram.com", "Meta", "Instagram"], ["whatsapp.net", "Meta", "WhatsApp"], ["whatsapp.com", "Meta", "WhatsApp"], ["fbcdn.net", "Meta", "pictures and video for Facebook and Instagram"],
  ["discord.gg", "Discord", "Discord"], ["discord.com", "Discord", "Discord"], ["spotify.com", "Spotify", "Spotify"], ["scdn.co", "Spotify", "Spotify music"], ["steampowered.com", "Valve", "Steam"], ["steamcontent.com", "Valve", "Steam downloads"], ["slack.com", "Slack", "Slack"], ["notion.so", "Notion", "Notion"], ["vercel.app", "Vercel", "a site hosted on Vercel"], ["vercel.com", "Vercel", "Vercel"], ["supabase.co", "Supabase", "a Supabase project"], ["sentry.io", "Sentry", "error reports from an app"], ["icloud.com", "Apple", "iCloud"], ["apple.com", "Apple", "an Apple service"],
  ["cloudfront.net", "Amazon", "files for a site, delivered by Amazon"], ["amazonaws.com", "Amazon", "a service on Amazon Web Services"], ["akamaiedge.net", "Akamai", "files for a site, delivered by Akamai"],
  ["huggingface.co", "Hugging Face", "AI models and datasets"], ["ollama.com", "Ollama", "AI model downloads"], ["docker.io", "Docker", "container images"], ["nuget.org", "NuGet", ".NET packages"], ["wikipedia.org", "Wikipedia", "Wikipedia"], ["reddit.com", "Reddit", "Reddit"],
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

/** Network prefix in bits -> owner, for IPv4 and IPv6. The first owner listed wins, so a site beats the cloud it runs on. */
let prefixes: { v4: Map<string, string>; v6: Map<string, string>; lengths: Record<"v4" | "v6", number[]> } | undefined;
function ownerOf(address: string): string | undefined {
  if (!prefixes) {
    prefixes = { v4: new Map(), v6: new Map(), lengths: { v4: [], v6: [] } };
    for (const [owner, list] of Object.entries(OWNERS)) for (const cidr of list.split(" ")) {
      const [net, len] = cidr.split("/"), v = net.includes(":") ? "v6" : "v4", key = bits(net)!.slice(0, Number(len));
      if (!prefixes[v].has(key)) prefixes[v].set(key, owner);
      if (!prefixes.lengths[v].includes(Number(len))) prefixes.lengths[v].push(Number(len));
    }
    prefixes.lengths.v4.sort((a, b) => b - a); prefixes.lengths.v6.sort((a, b) => b - a);
  }
  const v = address.length === 32 ? "v4" : "v6";
  for (const len of prefixes.lengths[v]) { const owner = prefixes[v].get(address.slice(0, len)); if (owner) return owner; }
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
    const owner = ownerOf(b);
    return owner ? { owner, about: NETWORK_ABOUT[owner], basis: "address range" } : null;
  }
  for (const [name, owner, about] of HOST) if (host === name || host.endsWith(`.${name}`)) return { owner, about, basis: "hostname" };
  return null;
}
