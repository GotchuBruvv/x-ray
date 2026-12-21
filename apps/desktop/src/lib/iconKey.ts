import type { GNode } from "@xray/graph";

/** Icon keys: "brand/<provider>", "program/<name>", "glyph/<name>" (bundled) or "win/<image.exe>" (asked from Windows). */

const PROGRAM: Record<string, string> = {
  "node.exe": "nodejs", "npm.cmd": "npm", "npx.cmd": "npm", "pnpm.cmd": "pnpm", "pnpm.exe": "pnpm", "git.exe": "git",
  "python.exe": "python", "python3.exe": "python", "py.exe": "python", "docker.exe": "docker", "cargo.exe": "rust", "rustc.exe": "rust",
  "go.exe": "go", "java.exe": "java", "bash.exe": "console", "sh.exe": "console",
};
const PROVIDER_IMAGE: Record<string, string> = {
  "claude.exe": "claude-code", "codex.exe": "codex", "agy.exe": "antigravity", "antigravity.exe": "antigravity", "gemini.exe": "gemini-cli",
  "opencode.exe": "opencode", "cursor.exe": "cursor", "ollama.exe": "ollama", "ollama app.exe": "ollama", "lm studio.exe": "lmstudio",
};
const EXT: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "react_ts", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "react",
  json: "json", md: "markdown", mdx: "markdown", css: "css", html: "html", yml: "yaml", yaml: "yaml", toml: "toml", sql: "database",
  py: "python", rs: "rust", go: "go", cs: "csharp", java: "java", c: "c", h: "c", cpp: "cpp", svg: "svg",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", ico: "image", ps1: "powershell", sh: "console", bat: "console", cmd: "console",
};
const TOOL: Record<string, string> = {
  bash: "program/console", shell: "program/console", powershell: "program/powershell",
  read: "glyph/file-text", notebookread: "glyph/file-text", write: "glyph/file-plus", edit: "glyph/file-pen", multiedit: "glyph/file-pen",
  notebookedit: "glyph/file-pen", apply_patch: "glyph/file-pen", grep: "glyph/search", glob: "glyph/search", websearch: "glyph/search",
  webfetch: "glyph/globe", todowrite: "glyph/list-todo", task: "glyph/bot", agent: "glyph/bot",
};

export function fileIcon(name: string): string {
  // editors write "math.js.tmp.24120.ab12" before renaming: use the real extension
  const n = name.toLowerCase().replace(/\.tmp(\.[\w-]+)*$/, "");
  if (n === "package.json" || n === "package-lock.json") return "program/npm";
  if (n === "pnpm-lock.yaml" || n === "pnpm-workspace.yaml") return "program/pnpm";
  if (n === "dockerfile") return "program/docker";
  if (n.startsWith(".git")) return "program/git";
  if (/^vite\.config\./.test(n)) return "program/vite";
  if (/\.(test|spec)\.tsx?$/.test(n)) return "program/test-ts";
  if (/\.(test|spec)\.[cm]?jsx?$/.test(n)) return "program/test-js";
  const dot = n.lastIndexOf(".");
  const ext = dot > 0 ? n.slice(dot + 1) : "";
  return `program/${Object.hasOwn(EXT, ext) ? EXT[ext] : "file"}`;
}

export function programIcon(image: string): string {
  const n = image.toLowerCase().replace(/ ×\d+$/, "");
  if (Object.hasOwn(PROVIDER_IMAGE, n)) return `brand/${PROVIDER_IMAGE[n]}`;
  if (Object.hasOwn(PROGRAM, n)) return `program/${PROGRAM[n]}`;
  if (/^codex-.+\.exe$/.test(n)) return "brand/codex"; // Codex ships its own helper executables
  return n.endsWith(".exe") ? `win/${n}` : "program/console";
}

export function toolIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.startsWith("subagent")) return "glyph/bot";
  if (Object.hasOwn(TOOL, n)) return TOOL[n];
  return n.startsWith("mcp__") || n.includes(".") ? "glyph/plug" : "glyph/wrench";
}

export function nodeIcon(n: Pick<GNode, "type" | "label" | "provider"> & Partial<Pick<GNode, "meta">>): string | null {
  switch (n.type) {
    case "agent": return n.provider ? `brand/${n.provider}` : null;
    case "process": return programIcon(String(n.meta?.image ?? n.label));
    case "tool": return toolIcon(n.label);
    case "file": return fileIcon(n.label);
    case "directory": return "program/folder-base";
    case "repo": return "program/git";
    case "host": return "glyph/globe";
    case "web": return n.meta?.role === "opened" || n.meta?.role === "result" ? "glyph/file-text" : "glyph/search";
    case "artifact": return /plan|todo/i.test(n.label) ? "glyph/list-todo" : /prompt/i.test(n.label) ? "glyph/message-square" : "glyph/file-check";
    default: return null;
  }
}
