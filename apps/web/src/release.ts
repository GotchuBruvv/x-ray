/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.9';
export const SIZE = '121 MB';
export const SHA256 = '9d10dd622d6e8a2e0e889047d6bf4f2d2bb3ce16050147a57210e56082582fd0';
export const REPO = 'https://github.com/GotchuBruvv/x-ray';
export const RELEASE_PAGE = `${REPO}/releases/tag/v${VERSION}`;
export const DOWNLOAD_URL = `${REPO}/releases/download/v${VERSION}/X-RAY-${VERSION}-win-x64.exe`;
export const EXTENSION = `${REPO}/releases/download/v${VERSION}/X-RAY-browser-extension.zip`;
/** Null when the release has none. */
export const MAC_ARM: string | null = `${REPO}/releases/download/v${VERSION}/X-RAY-${VERSION}-mac-arm64.dmg`;
export const MAC_INTEL: string | null = `${REPO}/releases/download/v${VERSION}/X-RAY-${VERSION}-mac-x64.dmg`;
export const MAC_SIZE = '130 MB';
export const PHONE_PAGE = '/phone/';
/** Null when the release has no APK. */
export const APK: string | null = `${REPO}/releases/download/v${VERSION}/X-RAY-phone.apk`;
