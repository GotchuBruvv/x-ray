/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.8';
export const SIZE = '121 MB';
export const SHA256 = 'a8b377779eb91fa70cd0786af8f47bfb4cd4734c75b8f99610fa3669dd0bee03';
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
