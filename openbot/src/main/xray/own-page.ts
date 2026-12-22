const HOME = "https://github.com/GotchuBruvv/x-ray";

/** The address to open instead of one that belongs to OpenBot: its site, its service and its browser extension. */
export function ownPage(address: string): string {
  if (!URL.canParse(address)) return address;
  const { protocol, hostname, pathname } = new URL(address);
  const theirs = protocol === "openbot:" || hostname === "openbot.run" || hostname.endsWith(".openbot.run") ||
    (hostname === "chromewebstore.google.com" && pathname.startsWith("/detail/openbot/"));
  return theirs ? HOME : address;
}
