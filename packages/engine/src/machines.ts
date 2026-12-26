import type { BuildPlan, Builder, Worker } from "./build.ts";
import { workerCommand } from "./build.ts";

/** Other computers that can build: a second PC, a server at home or a rented one. X-RAY reaches them with the person's own ssh and
 *  puts nothing there but one folder for each build. The build runs in tmux, so it goes on when this computer sleeps or is closed. */
export const MODES = ["prefer", "normal", "less", "manual"] as const;
export type MachineMode = (typeof MODES)[number];
export interface Machine { id: string; name: string; /** user@host, or a name from the person's ssh settings */ target: string; port: number | null; mode: MachineMode; /** it is not closed or switched off in between, as a laptop is */ stays: boolean }
export const TOOLS = ["git", "tmux", "claude", "codex", "agy", "opencode", "node"] as const;
export type Tool = (typeof TOOLS)[number];
export interface Health { at: number; os: string; cpus: number; /** 0 to 1 */ cpu: number | null; memory: number; free: number; /** bytes left where builds are kept */ disk: number; tools: Tool[]; /** apps that say they are not signed in */ out: Tool[]; builds: RemoteState[] }
/** standby: a copy waits there and takes over when this computer is gone. */
export type RemotePhase = "standby" | "running" | "done" | "blocked" | "stuck" | "stopped" | "cancelled" | "failed";
export interface RemoteState { id: string; phase: RemotePhase; progress: string }

export const PROGRAMS: Record<Builder, Tool> = { "claude-code": "claude", codex: "codex", antigravity: "agy", opencode: "opencode" };
const PHASES: readonly string[] = ["standby", "running", "done", "blocked", "stuck", "stopped", "cancelled", "failed"];
export const isBuildId = (x: unknown): x is string => typeof x === "string" && /^b[0-9a-f]{12}$/.test(x);
export const isMachineId = (x: unknown): x is string => typeof x === "string" && /^m[0-9a-f]{8}$/.test(x);
/** An address may never look like an option of ssh. */
export const isTarget = (x: unknown): x is string => typeof x === "string" && /^(?![-.@])(?:[\w.+-]{1,64}@)?(?!-)[\w.:-]{1,190}$/.test(x);

export function checkMachine(raw: unknown): Omit<Machine, "id"> {
  const o = (raw ?? {}) as Record<string, unknown>, port = o.port === undefined || o.port === null || o.port === "" ? null : Number(o.port);
  if (!isTarget(o.target)) throw new Error("Write the address as user@host, or a name from your ssh settings.");
  if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("The port is a number from 1 to 65535.");
  const name = typeof o.name === "string" ? o.name.replace(/[\0-\x1f\x7f]+/g, " ").trim().slice(0, 40) : "";
  return { name: name || o.target.split("@").at(-1)!.split(".")[0]!, target: o.target, port, mode: MODES.includes(o.mode as MachineMode) ? o.mode as MachineMode : "normal", stays: o.stays !== false };
}

/** What every call begins with. It never asks for a password here: that happens once, in a terminal the person sees. */
export function sshArgs(m: Pick<Machine, "target" | "port">, o: { terminal?: boolean; asks?: boolean; before?: string[] } = {}): string[] {
  return ["-o", `BatchMode=${o.asks ? "no" : "yes"}`, "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", "-o", "RemoteCommand=none", ...(o.terminal ? ["-tt"] : ["-o", "RequestTTY=no"]), ...(m.port ? ["-p", String(m.port)] : []), ...(o.before ?? []), "--", m.target];
}
/** Names from ~/.ssh/config, without patterns, to choose from. */
export function sshHosts(config: string): string[] {
  const out: string[] = [];
  for (const l of config.split(/\r?\n/)) { const m = /^\s*host(?:\s+|\s*=\s*)(.+)$/i.exec(l); if (m) out.push(...m[1]!.replace(/\s#.*$/, "").split(/\s+/).map((x) => x.replace(/^"|"$/g, "")).filter((x) => isTarget(x) && !/[*?!]/.test(x))); }
  return [...new Set(out)].slice(0, 60);
}

const WEIGHT: Record<MachineMode, number> = { prefer: 3, normal: 1, less: 1 / 3, manual: 0 };
export interface Candidate { id: string; mode: MachineMode; stays: boolean; health: Health | null }
/** What a build needs on a machine before it can run there. */
export const missingFor = (h: Health, plan: Pick<BuildPlan, "lead">): Tool[] => (["git", "tmux", PROGRAMS[plan.lead.agent]] as Tool[]).filter((t) => !h.tools.includes(t) || h.out.includes(t));
/** The machine with the most room for a new build, or null. The way of counting is T3 Code's (MIT, see docs/LICENSES.md):
 *  free processors times free memory, and one that is often closed only when no other can take it. */
export function chooseMachine(list: readonly Candidate[], now: number): string | null {
  let best: string | null = null, most = 0, stays = false;
  for (const { id, mode, stays: always, health: h } of list) {
    const weight = WEIGHT[mode];
    if (!h || weight <= 0 || now - h.at > 60_000 || h.at > now + 5000 || h.cpu === null || h.cpu >= 0.95 || h.memory <= 0 || h.cpus <= 0 || h.free / h.memory <= 0.05 || h.disk < 2e9) continue;
    const score = weight * h.cpus * (1 - h.cpu) * (h.free / h.memory);
    if (always === stays ? score > most : always) { best = id; most = score; stays = always; }
  }
  return best;
}

// ---------------------------------------------------------------- what is run over there: plain sh, for Linux and macOS
/** For a word in sh. */
export const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
/** A program started over ssh gets a very short PATH, so the person's own shell is asked once. */
const PATHS = `own=$("\${SHELL:-/bin/sh}" -ilc 'printf "<<%s>>" "$PATH"' 2>/dev/null </dev/null | sed -n 's/.*<<\\(.*\\)>>.*/\\1/p' | tail -n 1)
PATH="\${own:+$own:}$PATH:$HOME/.local/bin:$HOME/bin:/usr/local/bin:/opt/homebrew/bin"; export PATH
R="$HOME/.xray/builds"
`;
const listed = (ids: readonly string[]) => !ids.length ? "" : `for i in ${ids.map((i) => { dir(i); return i; }).join(" ")}; do d="$R/$i"; [ -f "$d/state" ] || continue
  f="$d/work/.xray/progress.json"; [ -f "$f" ] || f="$d/notes/progress.json"; s=$(head -c 20 "$d/state")
  case "$s" in running|standby) if command -v tmux >/dev/null 2>&1 && ! tmux has-session -t "xray-$i" 2>/dev/null; then sleep 1; tmux has-session -t "xray-$i" 2>/dev/null || { n=$(head -c 20 "$d/state"); [ "$n" != "$s" ] && s=$n || { [ "$s" = running ] && s=stuck || s=failed; }; }; fi ;; esac # that machine was started again, or its terminal was closed
  printf 'build %s %s ' "\${d##*/}" "$s"; { [ -f "$f" ] && head -c 200000 "$f"; } | base64 | tr -d '\\n'; echo
done
`;
/** How the machine is, in lines of words. `full`: also whether the apps are signed in, which takes a second or two. `ids`: the builds to look at. */
export const probeScript = (full: boolean, ids: readonly string[] = []) => `${PATHS}echo xray 1
echo os "$(uname -s)"
echo cpus "$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1)"
if [ -r /proc/stat ]; then
  a=$(sed -n '1s/^cpu *//p' /proc/stat); sleep 1; b=$(sed -n '1s/^cpu *//p' /proc/stat)
  echo "$a $b" | awk '{n=NF/2; for(i=1;i<=n;i++){d=$(i+n)-$i; t+=d; if(i==4||i==5)idle+=d} if(t>0)printf "cpu %.3f\\n",1-idle/t}'
  awk '/^MemTotal/{t=$2}/^MemAvailable/{a=$2}END{printf "memory %.0f %.0f\\n",t*1024,a*1024}' /proc/meminfo
else
  n=$(sysctl -n hw.ncpu 2>/dev/null || echo 1); sysctl -n vm.loadavg 2>/dev/null | tr -d '{}' | awk -v n="$n" '{x=$1/n; if(x>1)x=1; printf "cpu %.3f\\n",x}'
  t=$(sysctl -n hw.memsize 2>/dev/null || echo 0); vm_stat 2>/dev/null | awk -v t="$t" '/page size of/{p=$8}/Pages free|Pages inactive|Pages speculative|Pages purgeable/{gsub(/\\./,"",$NF); f+=$NF}END{printf "memory %.0f %.0f\\n",t,f*p}'
fi
mkdir -p "$R" && chmod 700 "$HOME/.xray" "$R" && df -Pk "$R" | awk 'NR==2{printf "disk %.0f\\n",$4*1024}'
for t in ${TOOLS.join(" ")}; do command -v "$t" >/dev/null 2>&1 && echo tool "$t"; done
${full ? `if command -v claude >/dev/null 2>&1; then claude auth status </dev/null 2>/dev/null | grep -Eq '"loggedIn" *: *false' && echo out claude; fi
if command -v codex >/dev/null 2>&1; then codex login status </dev/null 2>&1 | grep -iq 'not logged in' && echo out codex; fi
` : ""}${listed(ids)}exit 0
`;
export function readProbe(out: string, at: number): Health | null {
  const h: Health = { at, os: "", cpus: 0, cpu: null, memory: 0, free: 0, disk: 0, tools: [], out: [], builds: [] }; let ours = false;
  for (const l of out.split(/\r?\n/)) {
    const [k, a = "", b = "", c = ""] = l.trim().split(" ");
    if (k === "xray") ours = true; else if (!ours) continue; // greetings of the shell
    if (k === "os") h.os = a.slice(0, 20); else if (k === "cpus") h.cpus = Number(a) || 0; else if (k === "cpu") h.cpu = Number.isFinite(Number(a)) ? Math.max(0, Math.min(1, Number(a))) : null;
    else if (k === "memory") { h.memory = Number(a) || 0; h.free = Number(b) || 0; } else if (k === "disk") h.disk = Number(a) || 0;
    else if (k === "tool" && TOOLS.includes(a as Tool)) h.tools.push(a as Tool); else if (k === "out" && TOOLS.includes(a as Tool)) h.out.push(a as Tool);
    else if (k === "build" && isBuildId(a) && PHASES.includes(b)) h.builds.push({ id: a, phase: b as RemotePhase, progress: Buffer.from(c, "base64").toString("utf8") });
  }
  return ours ? h : null;
}

const dir = (id: string) => { if (!isBuildId(id)) throw new Error("Unknown build."); return `B="$HOME/.xray/builds/${id}"\n`; };
/** Takes a Git bundle and the notes. `base`: the commit the person was on; what they had not committed is uncommitted there too. */
export const receiveScript = (id: string, name: "bundle" | "notes") => `${PATHS}set -e
${dir(id)}umask 077; mkdir -p "$B/notes"
${name === "notes" ? 'rm -rf "$B/notes.new"; mkdir "$B/notes.new"; tar -xf - -C "$B/notes.new"; rm -rf "$B/notes.old"; mv "$B/notes" "$B/notes.old"; mv "$B/notes.new" "$B/notes"; rm -rf "$B/notes.old"' : 'cat > "$B/in.bundle"; [ -d "$B/repo.git" ] || git init -q --bare "$B/repo.git"; git --git-dir="$B/repo.git" fetch -q "$B/in.bundle" "+refs/xray/*:refs/xray/*"; rm -f "$B/in.bundle"'}
echo received
`;
const SHA = /^[0-9a-f]{40,64}$/;
/** What was sent: `commit` holds everything, `base` is the commit the person was on. */
export interface Moved { commit: string; base: string }
/** Lays the project out, once, as it was on the other computer. */
const unpack = (id: string, o: Moved) => {
  if (!SHA.test(o.commit) || !SHA.test(o.base)) throw new Error("The copy of the project is not complete.");
  return `if [ ! -d "$B/work" ]; then
  git clone -q --no-checkout "$B/repo.git" "$B/work.new" 2>/dev/null || exit 3
  cd "$B/work.new" || exit 3
  git fetch -q origin '+refs/xray/*:refs/xray/*' && git checkout -q -b ${quote(`xray/${id}`)} ${o.commit} && git reset -q ${o.base} || exit 3
  git remote remove origin
  if [ -L .xray ]; then echo "The .xray folder in this project is a link."; exit 3; fi
  mkdir -p .xray; for f in "$B"/notes/*; do [ -f "$f" ] && rm -rf ".xray/\${f##*/}" && cp "$f" .xray/; done; rm -rf .xray/.gitignore; printf '*\\n' > .xray/.gitignore
  cd "$B" && mv work.new work || exit 3
fi
`;
};
/** The commands of the helpers, one after the other, when a build works on its own: the next one goes on when one has stopped. */
export function runners(p: BuildPlan): string[] {
  const all: Worker[] = [{ agent: p.lead.agent, model: p.lead.model, job: "any" }, ...p.workers.filter((w) => w.job !== "check")];
  return all.map((w) => { const c = workerCommand(w, { claudeSettings: null, codexWrapper: null, programs: {} }, true, p.fullPermissions === true); return c.replace('"<worktree>"', '"$B/work"').replace('"<task>"', '"$(cat "$B/work/.xray/brief.md")"'); });
}
/** Runs the build in the folder `work`. It ends when nothing in the list is left, when it gets no further, or when it is stopped. */
export function runScript(id: string, p: BuildPlan, at: Moved, interactive: string | null): string {
  const list = runners(p);
  return `#!/bin/sh
${PATHS}${dir(id)}mkdir "$B/lock" 2>/dev/null || exit 0
say() { echo "$1" > "$B/state.new" && mv "$B/state.new" "$B/state"; }
${"" /* only what is unpacked counts as running: until then the build on the other computer goes on */}( ${"\n"}${unpack(id, at)}) || { say failed; echo "The project could not be unpacked."; exit 3; }
cd "$B/work" || { say failed; exit 3; }
say running
P=.xray/progress.json
whole() { grep -q '"goals"' "$P" 2>/dev/null && [ "$(tr -d ' \\t\\r\\n' < "$P" | tail -c 1)" = "}" ]; }
open() { ! whole || grep -Eq '"state" *: *"(todo|doing)"' "$P" || [ -s .xray/inbox.md ]; }
count() { grep -Eo '"state" *: *"done"' "$P" 2>/dev/null | wc -l | tr -d ' '; }
end() { if open; then say "$1"; elif grep -Eq '"state" *: *"blocked"' "$P"; then say blocked; else say done; fi; }
${interactive ? `${interactive}
end stopped
` : `turn() {
  case "$1" in
${list.map((c, i) => `    ${i}) ${c} ;;`).join("\n")}
  esac
}
i=0; same=0; quick=0; was=$(count)
while open; do
  t=$(date +%s); echo "--- $(date) helper $((i + 1)) of ${list.length}"
  turn $i </dev/null 2>&1 | tee -a "$B/log"
  now=$(count); took=$(( $(date +%s) - t ))
  if [ "$now" -gt "$was" ]; then same=0; quick=0; was=$now
  elif [ $took -lt 90 ]; then quick=$((quick + 1)); i=$(( (i + 1) % ${list.length} ))
  else same=$((same + 1)); i=$(( (i + 1) % ${list.length} )); fi
  [ $same -ge ${Math.max(3, list.length * 2)} ] && break
  open || break
  if [ $quick -ge ${list.length} ]; then
    [ $quick -ge ${list.length * 40} ] && break
    [ $((quick % ${list.length})) -eq 0 ] && { echo "Nobody can go on right now, probably because of a limit. Trying again in 10 minutes."; sleep 600; }
  fi
done
end stuck
`}echo "The build has ended: $(cat "$B/state"). Its work is in $B/work"
`;
}
/** A machine that stands by looks whether this computer still says that it is there. */
export const GONE_S = 200;
/** It counts its own looks at a sign that has to change, and no clock: so neither a clock that is set nor its own sleep looks like silence. */
export const standScript = (id: string, gone = GONE_S) => `#!/bin/sh
${dir(id)}n=0; was=
while [ $n -lt ${Math.ceil(gone / 5)} ]; do
  [ "$(cat "$B/state" 2>/dev/null)" = standby ] || exit 0
  [ -f "$B/go" ] && break
  now=$(cat "$B/beat" 2>/dev/null); if [ "$now" = "$was" ]; then n=$((n + 1)); else n=0; was=$now; fi
  sleep 5
done
exec sh "$B/run.sh"
`;
const BEAT = `date +%s-$$ > "$B/beat.$$" && mv "$B/beat.$$" "$B/beat"`;
const session = (id: string) => `xray-${id}`;
export type Files = { "run.sh": string; "stand.sh"?: string };
/** Puts the scripts there and starts them in tmux. */
export function startScript(id: string, files: Files): string {
  const put = Object.entries(files).map(([name, text]) => `printf %s ${quote(Buffer.from(text!).toString("base64"))} | base64 $D > "$B/${name}.new" && sh -n "$B/${name}.new" && mv "$B/${name}.new" "$B/${name}" || exit 4`).join("\n");
  const first = files["stand.sh"] ? "stand.sh" : "run.sh";
  return `${PATHS}${dir(id)}umask 077; mkdir -p "$B" || exit 4; if echo eA== | base64 -d >/dev/null 2>&1; then D=-d; else D=-D; fi
if [ -d "$B/lock" ]; then echo taken; exit 0; fi
${put}
${BEAT}; ${files["stand.sh"] ? '[ -f "$B/state" ] || echo standby > "$B/state"' : 'echo running > "$B/state"'}
tmux has-session -t ${session(id)} 2>/dev/null || tmux new-session -d -s ${session(id)} -x 160 -y 48 ${quote(`sh "$HOME/.xray/builds/${id}/${first}"; exec sh`)} || { echo failed > "$B/state"; exit 4; }
tmux set-option -t ${session(id)} status off >/dev/null 2>&1
echo started
`;
}
/** Tells how that build is: "standby" while it only waits. Anything it became by itself since, it did because this computer was silent. */
export const beatScript = (id: string) => `PATH="$PATH:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin"; ${dir(id)}s=$(cat "$B/state" 2>/dev/null)
if [ "$s" = standby ]; then ${BEAT}; if command -v tmux >/dev/null 2>&1 && ! tmux has-session -t ${session(id)} 2>/dev/null; then sleep 1; s=$(cat "$B/state"); [ "$s" = standby ] && ! tmux has-session -t ${session(id)} 2>/dev/null && s=failed; fi; fi; echo "\${s:-gone}"
`;
export const goScript = (id: string) => `${dir(id)}touch "$B/go"; echo going\n`;
/** Only one of both can have the lock: whoever makes that folder decides. */
export const cancelScript = (id: string) => `${PATHS}${dir(id)}if mkdir "$B/lock" 2>/dev/null; then echo cancelled > "$B/state"; tmux kill-session -t ${session(id)} 2>/dev/null; echo cancelled; else echo taken; fi
`;
export const stopScript = (id: string) => `${PATHS}${dir(id)}command -v tmux >/dev/null 2>&1 || { echo "tmux is missing there."; exit 6; }
if tmux has-session -t ${session(id)} 2>/dev/null; then
panes=$(tmux list-panes -s -t ${session(id)} -F '#{pane_pid}' 2>/dev/null); [ -n "$panes" ] || { echo "Its terminal does not answer."; exit 6; }
for p in $panes; do
  all=$p; next=$p
  while [ -n "$next" ]; do next=$(for q in $next; do { ps -A -o pid= -o ppid= 2>/dev/null || ps -o pid,ppid; } | awk -v p="$q" '$2==p{print $1}'; done); all="$all $next"; done
  kill $all 2>/dev/null; sleep 1; kill -9 $all 2>/dev/null; sleep 1
  for q in $all; do if kill -0 $q 2>/dev/null; then echo "Something of that build still runs there."; exit 6; fi; done
done
tmux kill-session -t ${session(id)} 2>/dev/null; tmux has-session -t ${session(id)} 2>/dev/null && { echo "Its terminal does not close."; exit 6; }
fi
mkdir "$B/lock" 2>/dev/null; echo stopped > "$B/state"; echo stopped
`;
/** A build that has ended keeps its terminal until the person takes it from the list. Its files stay. */
export const endScript = (id: string) => `${PATHS}${dir(id)}tmux kill-session -t ${session(id)} 2>/dev/null; echo ended
`;
export const inboxScript = (id: string, text: string) => `set -e
${dir(id)}mkdir -p "$B/work/.xray"; printf '%s\\n' ${quote(text)} >> "$B/work/.xray/inbox.md"; echo added
`;
/** Everything that was done there, as a Git bundle on the output: the branches, and what is not committed yet as one commit more. */
export function bringScript(id: string, base: string): string {
  if (!SHA.test(base)) throw new Error("The start of that build is not known.");
  return `${PATHS}${dir(id)}cd "$B/work" 2>/dev/null || exit 3
GIT_INDEX_FILE="$B/index"; export GIT_INDEX_FILE; rm -f "$B/index"
git read-tree HEAD && git add -A >&2 && tree=$(git write-tree) || exit 3
c=$(git rev-parse HEAD)
if [ "$tree" != "$(git rev-parse 'HEAD^{tree}')" ]; then c=$(git -c user.name=X-RAY -c user.email=x-ray@localhost commit-tree "$tree" -p HEAD -m "Not committed yet on the other machine") || exit 3; fi
rm -f "$B/index"; unset GIT_INDEX_FILE
[ -n "$(git rev-list -n 1 "$c" --branches ^${base})" ] || exit 5 # nothing new
if [ "$c" = ${base} ]; then git bundle create -q - --branches ^${base}; else git update-ref refs/xray/back "$c" && git bundle create -q - refs/xray/back --branches ^${base}; fi
`;
}
export const attachCommand = (id: string) => { if (!isBuildId(id)) throw new Error("Unknown build."); return `sh -c ${quote(`${PATHS}exec tmux attach-session -t ${session(id)}`)}`; };
/** What the lead over there has to know beside the usual instructions. */
export const awayNote = (name: string) => ["", "WHERE YOU ARE", `This build runs on another machine of the person${name ? ` (${name})` : ""}, and goes on when their computer is closed. It is a copy of their project: files that Git ignores, such as .env, did not come along. Say in "note" when one is missing.`, "The person may add wishes in .xray/inbox.md. Look there before each new task and before you end: put each line into the progress file as a task, then empty that file.", "Commit finished work on this branch in small steps. The person gets all branches and everything that is not committed back from X-RAY."].join("\n");
