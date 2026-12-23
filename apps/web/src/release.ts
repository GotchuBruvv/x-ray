/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.18';
export const SIZE = '258 MB';
export const SHA256 = '7d6ae9e4668bd7eb88f9a15f1edec249dc0ab79529d7679f542bf89c3b956a64';
export const REPO = 'https://github.com/GotchuBruvv/x-ray';
export const RELEASE_PAGE = `${REPO}/releases/tag/v${VERSION}`;
export const DOWNLOAD_URL = `${REPO}/releases/download/v${VERSION}/X-RAY-${VERSION}-win-x64.exe`;
export const EXTENSION = `${REPO}/releases/download/v${VERSION}/X-RAY-browser-extension.zip`;
/** Null when the release has none. */
export const MAC_ARM: string | null = `${REPO}/releases/download/v0.1.0-alpha.9/X-RAY-0.1.0-alpha.9-mac-arm64.dmg`;
export const MAC_INTEL: string | null = `${REPO}/releases/download/v0.1.0-alpha.9/X-RAY-0.1.0-alpha.9-mac-x64.dmg`;
export const MAC_SIZE = '130 MB';
export const PHONE_PAGE = '/phone/';
/** Null when the release has no APK. */
export const APK: string | null = `${REPO}/releases/download/v0.1.0-alpha.18/X-RAY-phone.apk`;
