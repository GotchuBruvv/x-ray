/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.32';
export const SIZE = '262 MB';
export const SHA256 = '59fafcf52b53d25e4342702365ed88322abd0ebec9d8f0c3300a03db9c2a89f2';
export const REPO = 'https://github.com/GotchuBruvv/x-ray';
export const RELEASE_PAGE = `${REPO}/releases/tag/v${VERSION}`;
export const DOWNLOAD_URL = `${REPO}/releases/download/v${VERSION}/X-RAY-${VERSION}-win-x64.exe`;
export const EXTENSION = `${REPO}/releases/download/v${VERSION}/X-RAY-browser-extension.zip`;
/** Null when the release has none. */
export const MAC_ARM: string | null = `${REPO}/releases/download/v0.1.0-alpha.30/X-RAY-0.1.0-alpha.30-mac-arm64.dmg`;
export const MAC_INTEL: string | null = `${REPO}/releases/download/v0.1.0-alpha.30/X-RAY-0.1.0-alpha.30-mac-x64.dmg`;
export const MAC_SIZE = '270 MB';
export const PHONE_PAGE = '/phone/';
/** Null when the release has no APK. */
export const APK: string | null = `${REPO}/releases/download/v0.1.0-alpha.32/X-RAY-phone.apk`;
