/** Change these four together for each release. */
export const VERSION = '0.1.0-alpha.14';
export const SIZE = '257 MB';
export const SHA256 = '91ea3cd5aa253e238c6dbfecbbd88b1a6ddfd02390d5fcf7505735ae3e66aa0f';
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
export const APK: string | null = `${REPO}/releases/download/v0.1.0-alpha.14/X-RAY-phone.apk`;
