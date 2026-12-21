import type { XrayHostApi, XrayPage } from "../../../xray-pages";
import { createSignal } from "solid-js";

declare global {
  interface Window {
    /** Only the desktop app has it. */
    xrayHost?: XrayHostApi;
  }
}

const [xrayPage, setXrayPage] = createSignal<XrayPage | null>(null);

export { xrayPage };
export const xrayAvailable = (): boolean => window.xrayHost !== undefined;

export function openXrayPage(page: XrayPage): void {
  setXrayPage(page);
}

export function closeXrayPage(): void {
  setXrayPage(null);
}
