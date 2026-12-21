import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, closeSync, openSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findProgram } from "./terminals.ts";
import type { HutchState } from "@xray/engine";

const pin = "6a2f479de92a3a04edd047281c663b4ae5d257b9";
const installer = `import os, subprocess, sys, venv
here = sys.argv[1]
venv.create(here, with_pip=True)
py = os.path.join(here, "Scripts" if os.name == "nt" else "bin", "python")
code = subprocess.call([py, "-m", "pip", "install", "--disable-pip-version-check", "hutch[mcp,patchright] @ https://github.com/AbuCTF/Hutch/archive/" + sys.argv[2] + ".zip"])
sys.exit(code)
`;

function probe(file: string, args: string[], input?: string): Promise<boolean> {
  return new Promise(done => {
    const child = execFile(file, args, { timeout: 12000, windowsHide: true }, (err, out) => done(!err && (!input || out.includes("protocolVersion"))));
    child.stdin?.on("error", () => {});
    if (input) {
      // Wait for the initialize response before closing stdin. Early EOF can cancel the request.
      child.stdout?.once("data", () => child.stdin?.end());
      child.stdin?.write(input);
    } else child.stdin?.end();
  });
}

export function hutchTools(dir: string, settings: { on: boolean; attempted: string }, save: () => void, change: () => void) {
  const folder = join(dir, "hutch"), own = join(folder, process.platform === "win32" ? "Scripts/hutch-mcp.exe" : "bin/hutch-mcp");
  const marker = join(dir, "hutch-install"), script = join(dir, "install-hutch.py");
  let command = "", state: HutchState["state"] = "missing", note = "Hutch is not installed.";
  const status = (): HutchState => ({ state, note, on: settings.on });
  function update(next: HutchState["state"], message: string, file = "") {
    state = next; note = message; command = file; change();
  }
  const works = (file: string) => probe(file, [], JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "X-RAY", version: "1" } } }) + "\n");
  const checked = (async () => {
    if (existsSync(marker)) {
      if (existsSync(own) && readFileSync(marker, "utf8") === pin) update("ready", "", own);
      return;
    }
    const legacy = existsSync(own) ? own : findProgram("hutch-mcp")?.file;
    if (legacy && await works(legacy)) update("ready", "", legacy);
  })().catch(() => update("missing", "Could not check Hutch."));
  async function install() {
    mkdirSync(dir, { recursive: true });
    let python;
    for (const name of ["python3", "python"]) {
      const p = findProgram(name);
      if (p && !/WindowsApps/i.test(p.file) && await probe(p.file, [...p.before, "-I", "-c", "import sys;sys.exit(sys.version_info < (3,10))"])) { python = p; break; }
    }
    if (!python) return update("missing", "Install Python 3.10 or later first.");
    writeFileSync(marker, "incomplete");
    writeFileSync(script, installer);
    const log = openSync(join(dir, "install-hutch.log"), "w", 0o600);
    try {
      const ok = await new Promise<boolean>((done, fail) => {
        const child = spawn(python.file, [...python.before, "-I", script, folder, pin], { windowsHide: true, shell: false, stdio: ["ignore", log, log] });
        closeSync(log);
        child.once("error", fail).once("close", code => done(code === 0));
      });
      if (!ok || !existsSync(own) || !await works(own)) throw Error();
      writeFileSync(marker, pin);
      update("ready", "", own);
    } catch { update("failed", "Could not install Hutch. See install-hutch.log in the X-RAY data folder."); }
  }
  async function start() {
    await checked;
    if (state !== "ready" && state !== "installing") {
      update("installing", "Installing Hutch.");
      void install().catch(() => update("failed", "Could not start the Hutch installer."));
    }
    return status();
  }
  return {
    command: () => settings.on ? command : "",
    startup: async (version: string) => {
      await checked;
      if (settings.on && !command && settings.attempted !== version) {
        settings.attempted = version; save(); await start();
      }
    },
    api: {
      hutch: async () => { await checked; return status(); },
      hutchInstall: start,
      hutchUse: async (on: boolean) => {
        if (typeof on !== "boolean") throw new Error("Choose whether to use Hutch.");
        settings.on = on; save(); return status();
      },
    },
  };
}
