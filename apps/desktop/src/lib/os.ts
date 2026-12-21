export const MAC = /^Mac/.test(navigator.platform);
export const SYSTEM = MAC ? "macOS" : "Windows";
export const FILES_APP = MAC ? "Finder" : "Explorer";
