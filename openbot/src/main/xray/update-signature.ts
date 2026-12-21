import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { net } from "electron";
import { isOurs } from "./update-key";

const RELEASES = "https://github.com/GotchuBruvv/x-ray/releases/download";
const INSTALLER = /^X-RAY-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+?)?)-win-x64\.exe$/u;

/**
 * X-RAY's installers have no certificate of Windows. Each release has a signature made with X-RAY's own key instead, and
 * an update without the right one is not installed. Answers null when the file is X-RAY's, or says what is wrong.
 */
export async function xrayInstallerProblem(file: string, version: string): Promise<string | null> {
  try {
    const response = await net.fetch(`${RELEASES}/v${version}/X-RAY-${version}-win-x64.exe.sig`);
    if (!response.ok) return "The signature of this update is missing.";
    const signature = await firstBytes(response, 500);
    return isOurs(await readFile(file), version, signature) ? null : "This update is not signed by X-RAY.";
  } catch {
    return "The signature of this update could not be checked.";
  }
}

async function firstBytes(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader();
  let text = "";
  while (reader && text.length < limit) {
    const { done, value } = await reader.read();
    if (done) return text;
    text += Buffer.from(value).toString("latin1");
  }
  await reader?.cancel();
  return text.slice(0, limit);
}

/** The version in the name of a downloaded installer. electron-updater can put a prefix before the name. */
export function installerVersion(file: string): string | null {
  return INSTALLER.exec(basename(file).replace(/^temp-/u, ""))?.[1] ?? null;
}
