import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, delimiter, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { PROFILE_VARIABLE, isProfile, type ProfileApp } from "./seat.ts";

/** A second sign-in of an AI app: the app keeps it in a folder of its own, which one variable names. */
export interface AiProfile { agent: ProfileApp; /** what the person calls it, such as "claude2" */ name: string; /** where it really is, never a link that could lead to another sign-in later */ folder: string }

const APP: [ProfileApp, string][] = [["claude-code", "claude"], ["codex", "codex"]];
const VARIABLE: Record<string, ProfileApp> = { CLAUDE_CONFIG_DIR: "claude-code", CODEX_HOME: "codex" };
/** What only a folder that the app has used holds. */
const PROOF: Record<ProfileApp, string[]> = { "claude-code": [".credentials.json", ".claude.json"], codex: ["auth.json"], opencode: ["opencode"] };
/** Folders that programs fill by themselves: a sign-in that somebody set up is not there. */
const PASSING = /[\\/](node_modules|te?mp|downloads)[\\/]/i;
export const MOST_PROFILES = 12;
const MOST = MOST_PROFILES, SMALL = 64 * 1024;

export interface Place { home: string; path: string; env: Record<string, string | undefined>; platform?: string }
const key = (folder: string, platform = process.platform as string) => { const f = resolve(folder); return platform === "win32" ? f.toLowerCase() : f; };
/** Such a folder also stands in commands, so it may hold nothing that a shell would read as more than text. */
export const plainFolder = (folder: string) => isAbsolute(folder) && !/^[\\/]{2}/.test(folder) && folder.length <= 400 && !/[&"'`$%!\r\n\0;|<>*?]/.test(folder);

/** The folder a script names, with the usual ways to say "my home". Null when it cannot be known without running the script. */
export function folderIn(text: string, at: Place, script = ""): string | null {
  const known: Record<string, string | undefined> = { HOME: at.home, USERPROFILE: at.home, HOMEPATH: at.home, APPDATA: at.env.APPDATA, LOCALAPPDATA: at.env.LOCALAPPDATA };
  const value = (whole: string, name: string) => known[name.toUpperCase()] ?? whole;
  const folder = text.trim().replace(/%HOMEDRIVE%(?=%HOMEPATH%)/gi, "").replace(/%~dp0\\?/gi, () => script ? dirname(script) + "/" : "%").replace(/%(\w+)%/g, value)
    .replace(/\$env:(\w+)/gi, value).replace(/\$\{(\w+)\}/g, value).replace(/\$(\w+)/g, value).replace(/^~(?=$|[\\/])/, () => at.home).replace(/\\ /g, " ");
  return plainFolder(folder) ? resolve(folder) : null;
}

const SET = /(?:^|[\s"'`;&({:])(CLAUDE_CONFIG_DIR|CODEX_HOME)(?:\s*=\s*|[ \t]+(?=[~$"'\/]))(?:"([^"\r\n]*)"|'([^'\r\n]*)'|((?:\\ |[^\s"';&|)}])+))/gi; // fish writes: set -x NAME folder
const SET_QUOTED = /"(CLAUDE_CONFIG_DIR|CODEX_HOME)=([^"\r\n]*)"/gi; // set "NAME=C:\with space"
/** Every place in a script that gives one of the apps another folder. `name` is the alias or function it stands in. */
export function namedIn(script: string): { agent: ProfileApp; folder: string; name: string }[] {
  const text = script.replace(/^[ \t]*(?:#|::|@?rem\b).*$/gim, ""); // what is only a note sets nothing
  const found: { agent: ProfileApp; folder: string; name: string; at: number }[] = [], taken = new Set<number>();
  const put = (variable: string, folder: string, at: number) => {
    const before = text.slice(Math.max(0, at - 600), at), line = before.slice(before.lastIndexOf("\n") + 1);
    const alias = /^\s*alias\s+(?:-\w+\s+)*([\w.-]+)[=\s]/.exec(line)?.[1];
    const made = [...before.matchAll(/(?:^|\n)\s*(?:function\s+([\w.-]+)|([\w.-]+)\s*\(\)\s*\{)/gi)].at(-1), open = made && !/\n(?:\}|end\b)/.test(before.slice(made.index + 1));
    found.push({ agent: VARIABLE[variable.toUpperCase()], folder, name: alias ?? (open ? made[1] ?? made[2] : "") ?? "", at });
  };
  for (const m of text.matchAll(SET_QUOTED)) { taken.add(m.index + 1); put(m[1], m[2], m.index); }
  for (const m of text.matchAll(SET)) { const at = m.index + m[0].indexOf(m[1]); if (!taken.has(at)) put(m[1], m[2] ?? m[3] ?? m[4] ?? "", at); }
  return found.filter((x) => x.folder).sort((a, b) => a.at - b.at).map(({ at: _at, ...x }) => x);
}

const tidy = (name: string) => name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^[-_]+|-+$/g, "").slice(0, 24);
/** ".claude-second" is "second", ".claude2" is "claude2". */
function nameOf(folder: string, program: string) {
  const base = basename(folder).replace(/^\./, ""), rest = base.toLowerCase().startsWith(program) ? base.slice(program.length) : base;
  return tidy(/^[-_.]./.test(rest) ? rest : base) || "second";
}
const real = async (f: string) => { try { return await realpath(f); } catch { return resolve(f); } };
const used = async (agent: ProfileApp, folder: string) => { try { if (!(await stat(folder)).isDirectory()) return false; } catch { return false; } for (const f of PROOF[agent]) try { await stat(join(folder, f)); return true; } catch { /* the next one */ } return false; };
const list = async (d: string) => { try { return await readdir(d, { withFileTypes: true }); } catch { return []; } };
const small = async (f: string) => { try { const s = await stat(f); return s.isFile() && s.size <= SMALL ? await readFile(f, "utf8") : ""; } catch { return ""; } };

/**
 * Finds the other sign-ins of Claude Code and Codex on this computer, as people set them up for a terminal: a small script
 * such as claude2.cmd, an alias or function of the shell, or only a folder such as ~/.claude-work. Files are read, never run,
 * and nothing in them is kept except the name and the folder. `added` come first: the person gave those their names here.
 * `known` are those of earlier times: a folder keeps the name it had, and no other folder ever gets that name, so that a saved plan
 * can never mean another account.
 */
export async function findProfiles(at: Place, added: AiProfile[] = [], hidden: string[] = [], known: AiProfile[] = []): Promise<AiProfile[]> {
  const platform = at.platform ?? process.platform, win = platform === "win32", same = (f: string) => key(f, platform);
  const out: AiProfile[] = [], seen = new Set<string>(), off = new Set(hidden);
  for (const [agent, program] of APP) for (const f of [join(at.home, `.${program}`), at.env[PROFILE_VARIABLE[agent]] ?? ""]) if (f) seen.add(`${agent}|${same(await real(f))}`); // the usual ones
  const inHome = (f: string) => { const all = resolve(f), root = resolve(at.home); return (same(all).startsWith(same(root)) ? all.slice(root.length) : all) + "/"; };
  const put = async (agent: ProfileApp, folder: string, wanted: string, own = false) => {
    if (!plainFolder(folder) || out.filter((x) => x.agent === agent).length >= MOST || !own && PASSING.test(inHome(folder))) return;
    const place = await real(folder), id = `${agent}|${same(place)}`;
    // On a Mac, Claude Code files its sign-in under the path it was started with, so there the path stays as the person wrote it.
    const where = agent === "claude-code" && platform === "darwin" ? resolve(folder) : place;
    if (!plainFolder(where) || seen.has(id) || (!own && off.has(id))) return;
    if (!own && !await used(agent, folder)) return;
    const program = agent === "claude-code" ? "claude" : agent, from = tidy(wanted), first = isProfile(from) && from.toLowerCase() !== program ? from : nameOf(folder, program);
    const before = known.find((x) => x.agent === agent && same(x.folder) === same(where)), taken = [...out, ...known.filter((x) => x !== before)];
    let name = before?.name ?? first; for (let n = 2; !before && taken.some((x) => x.agent === agent && x.name.toLowerCase() === name.toLowerCase()); n++) name = `${first.slice(0, 21)}-${n}`;
    seen.add(id); out.push({ agent, name, folder: where });
  };
  for (const p of added) await put(p.agent, p.folder, p.name, true);
  // Small start scripts on PATH. System folders hold thousands of programs and none of these.
  const dirs = [...new Set(at.path.split(win ? ";" : delimiter).map((d) => d.replace(/^"|"$/g, "")).filter((d) => isAbsolute(d) && !d.startsWith("\\\\") && !(win ? /^[a-z]:\\windows(\\|$)/i : /^\/(usr\/)?s?bin\/?$/).test(d)))].slice(0, 80);
  for (const d of dirs) for (const e of (await list(d)).filter((e) => !e.isDirectory() && (win ? /\.(cmd|bat|ps1)$/i.test(e.name) : extname(e.name) === "" || e.name.endsWith(".sh"))).slice(0, 1500)) {
    const f = join(d, e.name);
    try { if ((await lstat(f)).size > 8 * 1024) continue; } catch { continue; }
    for (const x of namedIn(await small(f))) { const folder = folderIn(x.folder, at, f); if (folder) await put(x.agent, folder, basename(e.name, extname(e.name))); }
  }
  const documents = [join(at.home, "Documents"), join(at.home, "OneDrive", "Documents")], shells = win ? documents.flatMap((d) => ["WindowsPowerShell", "PowerShell"].flatMap((s) => ["profile.ps1", "Microsoft.PowerShell_profile.ps1"].map((f) => join(d, s, f)))) : [];
  for (const f of [...shells, ...[".bashrc", ".bash_profile", ".bash_aliases", ".profile", ".zshrc", ".zprofile", ".aliases", ".config/fish/config.fish", ".config/powershell/Microsoft.PowerShell_profile.ps1"].map((x) => join(at.home, x))])
    for (const x of namedIn(await small(f))) { const folder = folderIn(x.folder, at, f); if (folder) await put(x.agent, folder, x.name); }
  for (const e of await list(at.home)) for (const [agent, program] of APP) if (e.name.toLowerCase().startsWith(`.${program}`) && e.name.length > program.length + 1 && (e.isDirectory() || e.isSymbolicLink())) await put(agent, join(at.home, e.name), "");
  return out;
}
/** Whether two of them are the same sign-in. */
export const sameProfile = (a: AiProfile, b: AiProfile) => a.agent === b.agent && key(a.folder) === key(b.folder);
/** How a profile is remembered that the person does not want to see. */
export const hiddenKey = async (p: AiProfile, platform?: string) => `${p.agent}|${key(await real(p.folder), platform)}`;
