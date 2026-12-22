/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.15';
export const SIZE = '257 MB';
export const SHA256 = 'b8fae2ec9b683728f0512f6c6295c6a4d5bb135492c655343b3ccf0e74ed2e73';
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
export const APK: string | null = `${REPO}/releases/download/v0.1.0-alpha.15/X-RAY-phone.apk`;
