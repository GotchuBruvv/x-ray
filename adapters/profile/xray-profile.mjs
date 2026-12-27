#!/usr/bin/env node
// Starts an AI app with another sign-in of the person: node xray-profile.mjs CLAUDE_CONFIG_DIR=<folder> <program> [args...]
// An empty folder means the usual sign-in, for a worker of an app whose lead runs with another one.
// It exists because "NAME=value program" is written differently in every shell. Arguments are passed on as they are, without a shell.
import { spawn } from "node:child_process";

const [set = "", file, ...args] = process.argv.slice(2);
const m = /^(CLAUDE_CONFIG_DIR|CODEX_HOME|XDG_DATA_HOME)=(.*)$/.exec(set);
if (!m || !file) { console.error("usage: xray-profile NAME=folder program [arguments]"); process.exit(2); }
// A key or token that the surrounding app was started with would be used instead of the sign-in in that folder.
const drop = m[1] === "CLAUDE_CONFIG_DIR" ? [m[1], "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] : m[1] === "CODEX_HOME" ? [m[1], "OPENAI_API_KEY", "CODEX_API_KEY"] : [m[1]];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !(m[2] ? drop : [m[1]]).includes(k.toUpperCase())));
if (m[2]) env[m[1]] = m[2];
const child = spawn(file, args, { stdio: "inherit", shell: false, windowsHide: true, env });
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => child.kill(s));
child.on("error", (e) => { console.error(`[xray] could not start ${file}: ${e.message}`); process.exit(127); });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
