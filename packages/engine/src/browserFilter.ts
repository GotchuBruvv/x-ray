/** Decides what the browser extension may report. Used by the extension before sending AND by X-RAY on arrival. No Node APIs. */
export interface BrowserVisit { kind: "page" | "search"; url: string; title: string; query?: string }

const PRIVATE_HOSTS = [
  // sign-in and identity
  "accounts.google.com", "myaccount.google.com", "login.microsoftonline.com", "login.live.com", "account.microsoft.com", "appleid.apple.com", "account.apple.com",
  "okta.com", "auth0.com", "onelogin.com", "duosecurity.com",
  // mail, chat, personal files and calendars
  "mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com", "mail.proton.me", "web.whatsapp.com", "web.telegram.org",
  "messenger.com", "drive.google.com", "docs.google.com", "calendar.google.com", "photos.google.com", "icloud.com", "onedrive.live.com",
  "dropbox.com", "dropboxusercontent.com", "box.com", "sharepoint.com", "1drv.ms", "mega.nz", "wetransfer.com", "we.tl", "slack.com", "discord.com", "teams.microsoft.com",
  // money, passwords
  "paypal.com", "stripe.com", "wise.com", "revolut.com", "coinbase.com", "binance.com", "1password.com", "bitwarden.com", "lastpass.com", "dashlane.com",
];
const PRIVATE_LABEL = /(^|[.-])(login|signin|sso|auth|oauth|idp|bank|banking|netbanking|webmail|mail|wallet|payments?)([.-]|$)|bank\.[a-z.]+$/i;
const PRIVATE_PATH = /(^|\/)(log-?in|log-?out|sign-?in|sign-?up|sign-?out|register|oauth2?|sso|saml2?|auth|authorize|password|passwd|reset|forgot|verify|mfa|2fa|otp|checkout|payments?|billing|invoices?|account|settings|admin|inbox|messages?)(\/|$|[._-])/i;
const LOCAL_HOST = /^(localhost|.*\.(localhost|local|internal|lan|home|corp|test)|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\.0\.0\.0|\[.*\]|[^.]+)$/i;
const SENSITIVE_HOST = /\.go\.[a-z]{2}$|bank|health|hospital|clinic|patient|mychart|webmd|mayoclinic|porn|adult|xvideos|xhamster|onlyfans|(^|[.-])(govt?|gob|gouv|mil|nic|nhs|med|medical|kaiserpermanente|kp|chase|wellsfargo|hsbc|citi|sbi|onlinesbi|icici|hdfc|anz|westpac|intranet|intra|private|corp|internal|home|lan|localdomain|local|office|vpn|router|nas|onion|xxx|sex)([.-]|$)/i;
const PRIVATE_ROUTE = /(?:^|[^a-z0-9])(?:log-?in|sign-?in|account|password|reset|shared?|invite|token|secret|magic|transfer|patient|portal|health|banking|adult|porn|intranet)(?:[^a-z0-9]|$)/i;
const SECRET = /[@%\\\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]|(?:\d[\s().-]*){9}|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|eyJ)[\w-]{5,}|[a-z0-9_]{24,}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}/i;
const SEARCH: [RegExp, string, string][] = [
  [/^(www\.)?google\.(?:com|(?:(?:co|com)\.)?[a-z]{2})$/, "/search", "q"], [/^(www\.)?bing\.com$/, "/search", "q"], [/^(www\.)?duckduckgo\.com$/, "/", "q"],
  [/^search\.brave\.com$/, "/search", "q"], [/^(www\.)?ecosia\.org$/, "/search", "q"], [/^(www\.)?startpage\.com$/, "/do/search", "query"],
];

export const visitText = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Returns what may be recorded for a page, or null when the page must not be recorded at all. */
export function filterVisit(rawUrl: string, _title: string, includeSearchWords = true): BrowserVisit | null {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (u.port || host.endsWith(".") || host.includes("..") || /(^|\.)xn--|^[\d.]+$/.test(host)) return null;
  if (LOCAL_HOST.test(host) || PRIVATE_LABEL.test(host) || SENSITIVE_HOST.test(host) || PRIVATE_HOSTS.some((h) => host === h || host.endsWith("." + h))) return null;
  let path: string;
  try { path = decodeURIComponent(u.pathname).normalize("NFKC"); } catch { return null; }
  if (SECRET.test(path) || /[;?#=]|\/(?:s|d|f|t|scl)\//i.test(path)) return null;
  // Only these exact static reference pages are public despite a reserved filename.
  const reference = u.protocol === "https:" && u.pathname === path && (
    (host === "developer.mozilla.org" && path === "/en-US/docs/Web/HTML/Reference/Elements/input/password") ||
    (host === "docs.djangoproject.com" && path === "/en/5.2/ref/contrib/admin/"));
  if ((PRIVATE_PATH.test(path) || PRIVATE_ROUTE.test(path)) && !reference) return null;
  if (path.split("/").some((part) => part.length >= 20 && /\d/.test(part) && /[a-z]/i.test(part))) return null;
  const url = u.protocol + "//" + host + u.pathname;
  if (url.length > 300) return null;
  const engine = SEARCH.find(([h, p]) => h.test(host) && u.pathname === p);
  if (!engine && /^(www\.)?google\./.test(host) && path.startsWith("/search")) return null;
  if (!engine) return { kind: "page", url, title: "" };
  const raw = (u.searchParams.get(engine[2]) ?? "").normalize("NFKC");
  if (!includeSearchWords || /\d{6}/.test(raw) || raw.length > 200 || SECRET.test(raw) ||
      /[=:]|password|passwd|secret|token|api[-_ ]?key|bearer|private key|otp|recovery phrase|seed phrase|[\w-]{20,}/i.test(raw)) return null;
  const query = visitText(raw, 200);
  return query ? { kind: "search", url, title: "", query } : null;
}
