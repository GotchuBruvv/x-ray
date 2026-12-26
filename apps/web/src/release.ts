/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.25';
export const SIZE = '262 MB';
export const SHA256 = '78cab46082a599d1accd5848ee829755f0ca5dd099649f9bbb7fb3fe34f79fb8';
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
export const APK: string | null = `${REPO}/releases/download/v0.1.0-alpha.25/X-RAY-phone.apk`;
