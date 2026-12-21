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
// Whole path parts only: "/reset" is a private page, "/docs/git-reset" is not.
const SIGN_IN_PART = /^(?:(?:log|sign)[-_]?(?:in|on|out|off|up)|register|oauth2?|sso|saml2?|authorize|(?:reset|forgot|change|update|confirm|verify|set|recover)[-_]?(?:your[-_]?)?(?:password|passwd|email|account|phone|identity)|mfa|2fa|otp|magic[-_]?link)$/i;
const PRIVATE_PART = /^(?:auth|passwords?|passwd|reset|forgot|verify|verification|checkout|cart|orders?|payments?|billing|invoices?|(?:my[-_]?)?accounts?|profile|settings|preferences|admin|dashboard|inbox|messages?|dm|notifications|shared?|share[-_]?link|invites?|invitations?|join|tokens?|secrets?|transfers?|patients?|portal|health|medical|s|d|f|scl)$/i;
/** Public reference sites, where a page called "password" or "settings" is documentation. Sign-in pages stay blocked. */
const REFERENCE_HOST = /^(?:(?:docs?|developers?|learn|reference|api-docs|devdocs)\..+|.+\.(?:readthedocs\.io|wikipedia\.org)|(?:www\.)?(?:nodejs\.org|npmjs\.com|python\.org|pypi\.org|git-scm\.com|sqlite\.org|postgresql\.org|react\.dev|nextjs\.org|typescriptlang\.org|rust-lang\.org|docs\.rs|go\.dev|pkg\.go\.dev|php\.net|w3\.org|owasp\.org)|cheatsheetseries\.owasp\.org)$/i;
const LOCAL_HOST = /^(localhost|.*\.(localhost|local|internal|lan|home|corp|test)|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\.0\.0\.0|\[.*\]|[^.]+)$/i;
const SENSITIVE_HOST = /\.go\.[a-z]{2}$|bank|health|hospital|clinic|patient|mychart|webmd|mayoclinic|porn|adult|xvideos|xhamster|onlyfans|(^|[.-])(govt?|gob|gouv|mil|nic|nhs|med|medical|kaiserpermanente|kp|chase|wellsfargo|hsbc|citi|sbi|onlinesbi|icici|hdfc|anz|westpac|intranet|intra|private|corp|internal|home|lan|localdomain|local|office|vpn|router|nas|onion|xxx|sex)([.-]|$)/i;
const EMAIL = /[^\s/@]+(?:@|%40)[^\s/@]+\.[a-z]{2,}/i;
const KNOWN_KEY = /(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|eyJ)[\w-]{5,}|-----BEGIN/;
const LONG_NUMBER = /(?:\d[\s().-]*){9}/; // phone, card, account and ID numbers
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]/;
/** A run of characters that reads like a key or one-time link rather than words: "8f14e45fceea167a", not "write-ahead-logging-2026". */
const opaque = (text: string) => /[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}/i.test(text) || text.split(/[^A-Za-z0-9]+/).some((run) => run.length >= 40 || (run.length >= 16 && /\d/.test(run) && /[a-z]/i.test(run)) || (run.length >= 20 && /[a-z][A-Z]{2,}[a-z]|[A-Z][a-z][A-Z][a-z][A-Z]/.test(run)));
const personal = (text: string) => EMAIL.test(text) || KNOWN_KEY.test(text) || LONG_NUMBER.test(text.replace(/\b(?:19|20)\d\d-\d\d-\d\d\b/g, "date")) || opaque(text);
const SEARCH: [RegExp, string, string][] = [
  [/^(www\.)?google\.(?:com|(?:(?:co|com)\.)?[a-z]{2})$/, "/search", "q"], [/^(www\.)?bing\.com$/, "/search", "q"], [/^(www\.)?duckduckgo\.com$/, "/", "q"],
  [/^search\.brave\.com$/, "/search", "q"], [/^(www\.)?ecosia\.org$/, "/search", "q"], [/^(www\.)?startpage\.com$/, "/do/search", "query"],
];

export const visitText = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Returns what may be recorded for a page, or null when the page must not be recorded at all. */
export function filterVisit(rawUrl: string, title: string, includeSearchWords = true): BrowserVisit | null {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (u.port || host.endsWith(".") || host.includes("..") || /(^|\.)xn--|^[\d.]+$/.test(host)) return null;
  if (LOCAL_HOST.test(host)) return null;
  if (host !== "docs.stripe.com" && (PRIVATE_LABEL.test(host) || SENSITIVE_HOST.test(host) || PRIVATE_HOSTS.some((h) => host === h || host.endsWith("." + h)))) return null;
  let path: string;
  try { path = decodeURIComponent(u.pathname).normalize("NFKC"); } catch { return null; }
  if (HIDDEN.test(path) || /[%\\;?#=]/.test(path) || personal(path)) return null; // still encoded after decoding, or carrying a value
  const parts = path.split("/").map((part) => part.replace(/\.(?:html?|php|aspx?|jsp|do)$/i, ""));
  if (parts.some((part) => SIGN_IN_PART.test(part) || (PRIVATE_PART.test(part) && !REFERENCE_HOST.test(host)))) return null;
  const url = u.protocol + "//" + host + u.pathname;
  if (url.length > 300) return null;
  const engine = SEARCH.find(([h, p]) => h.test(host) && u.pathname === p);
  if (!engine && /^(www\.)?google\./.test(host) && path.startsWith("/search")) return null;
  if (!engine) {
    const clean = visitText(title, 200);
    return { kind: "page", url, title: personal(clean) ? "" : clean }; // the page still counts; a personal title does not
  }
  const raw = (u.searchParams.get(engine[2]) ?? "").normalize("NFKC");
  // "jwt refresh token" is a topic; "password: hunter2" is a secret
  if (!includeSearchWords || HIDDEN.test(raw) || raw.length > 200 || personal(raw) || /^[\d\s-]{4,}$/.test(raw) || /\b(?:pass(?:word|wd|code)?|pin|otp|token|secret|key|phrase)\b\s*(?:is\b|[:=])/i.test(raw)) return null;
  const query = visitText(raw, 200);
  return query ? { kind: "search", url, title: "", query } : null;
}
