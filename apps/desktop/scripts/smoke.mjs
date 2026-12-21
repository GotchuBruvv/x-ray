// Launch the built app headlessly-ish, let it render the demo, capture a screenshot, exit.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const electron = (await import("electron")).default;
const out = process.argv[2] ?? fileURLToPath(new URL("../../../docs/screenshots/demo-graph.png", import.meta.url));
const p = spawn(electron, [".", "--smoke"], { cwd: root, stdio: "inherit", env: { ...process.env, XRAY_SMOKE_OUT: out } });
const t = setTimeout(() => { console.error("SMOKE_TIMEOUT"); p.kill(); process.exit(2); }, 60000);
p.on("exit", (c) => { clearTimeout(t); process.exit(c ?? 0); });
