/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.26';
export const SIZE = '262 MB';
export const SHA256 = '268403491bcc10cee54ea40aa693adee1b1be31d7a6824a08161fe653d9bfc7f';
export const REPO = 'https://github.com/GotchuBruvv/x-ray';
export const RELEASE_PAGE = `${REPO}/releases/tag/v${VERSION}`;
export const DOWNLOAD_URL = `${REPO}/releases/download/v${VERSION}/X-RAY-${VERSION}-win-x64.exe`;
export const EXTENSION = `${REPO}/releases/download/v${VERSION}/X-RAY-browser-extension.zip`;
/** Null when the release has none. */
export const MAC_ARM: string | null = `${REPO}/releases/download/v0.1.0-alpha.23/X-RAY-0.1.0-alpha.23-mac-arm64.dmg`;
export const MAC_INTEL: string | null = `${REPO}/releases/download/v0.1.0-alpha.23/X-RAY-0.1.0-alpha.23-mac-x64.dmg`;
export const MAC_SIZE = '272 MB';
export const PHONE_PAGE = '/phone/';
/** Null when the release has no APK. */
export const APK: string | null = `${REPO}/releases/download/v0.1.0-alpha.26/X-RAY-phone.apk`;
