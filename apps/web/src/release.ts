/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.22';
export const SIZE = '262 MB';
export const SHA256 = '38c3262a706aa23f223d33dd0b789da358a33162a619bf9191dccde9e82b549c';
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
