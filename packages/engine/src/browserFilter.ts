/** Decides what the browser extension may report. Used by the extension before sending AND by X-RAY on arrival. No Node APIs. */
export interface BrowserVisit { kind: "page" | "search"; url: string; title: string; query?: string }

const PRIVATE_HOSTS = [
  // sign-in and identity
  "accounts.google.com", "myaccount.google.com", "login.microsoftonline.com", "login.live.com", "account.microsoft.com", "appleid.apple.com", "account.apple.com",
  "okta.com", "auth0.com", "onelogin.com", "duosecurity.com",
  // mail, chat, personal files and calendars
  "mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com", "mail.proton.me", "web.whatsapp.com", "web.telegram.org",
  "messenger.com", "drive.google.com", "docs.google.com", "calendar.google.com", "photos.google.com", "icloud.com", "onedrive.live.com",
  // money, passwords
  "paypal.com", "stripe.com", "wise.com", "revolut.com", "coinbase.com", "binance.com", "1password.com", "bitwarden.com", "lastpass.com", "dashlane.com",
];
const PRIVATE_LABEL = /(^|[.-])(login|signin|sso|auth|oauth|idp|bank|banking|netbanking|webmail|mail|wallet|payments?)([.-]|$)|bank\.[a-z.]+$/i;
const PRIVATE_PATH = /(^|\/)(log-?in|log-?out|sign-?in|sign-?up|sign-?out|register|oauth2?|sso|saml2?|auth|authorize|password|passwd|reset|forgot|verify|mfa|2fa|otp|checkout|payments?|billing|invoices?|account|settings|admin|inbox|messages?)(\/|$|[._-])/i;
const LOCAL_HOST = /^(localhost|.*\.(localhost|local|internal|lan|home|corp|test)|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\.0\.0\.0|\[.*\]|[^.]+)$/i;
const SEARCH: [RegExp, string, string][] = [
  [/^(www\.)?google\.[a-z.]+$/, "/search", "q"], [/^(www\.)?bing\.com$/, "/search", "q"], [/^(www\.)?duckduckgo\.com$/, "/", "q"],
  [/^search\.brave\.com$/, "/search", "q"], [/^(www\.)?ecosia\.org$/, "/search", "q"], [/^(www\.)?startpage\.com$/, "/do/search", "query"],
];

export const visitText = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Returns what may be recorded for a page, or null when the page must not be recorded at all. */
export function filterVisit(rawUrl: string, title: string, includeSearchWords = true): BrowserVisit | null {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (LOCAL_HOST.test(host) || PRIVATE_LABEL.test(host) || PRIVATE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  let path: string;
  try { path = decodeURIComponent(u.pathname); } catch { return null; }
  if (PRIVATE_PATH.test(path)) return null;
  // one-time links and share links carry their secret in the path
  if (path.split("/").some((part) => part.length >= 32 && /\d/.test(part) && /[a-z]/i.test(part) && !part.includes("-") && !part.includes(" "))) return null;
  const url = `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300);
  const engine = SEARCH.find(([h, p]) => h.test(host) && u.pathname === p);
  const query = engine ? visitText(u.searchParams.get(engine[2]) ?? "", 200) : "";
  if (engine && query) return includeSearchWords ? { kind: "search", url, title: "", query } : null; // the title would repeat the words
  return { kind: "page", url, title: visitText(title, 200) };
}
