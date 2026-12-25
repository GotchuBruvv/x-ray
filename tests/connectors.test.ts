import { Connectors, NO_ONE, restartForAccounts } from "../apps/desktop/electron/connectors";
import { hider } from "../apps/desktop/electron/terminals";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe as suite, afterEach, beforeEach, expect, it, vi } from "vitest";
import { accountEnv, checkAccount, choose, cleanProfiles, projectUses, SERVICES, type Profile, type Service } from "../packages/engine/src/connectors.ts";

let base: string, folder: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "xray-connect-"));
  folder = join(base, "project");
  mkdirSync(folder);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
function put(file: string, text: string) {
  const path = join(folder, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const remote = (url: string) => '[remote "origin"]\n url = ' + url;
it.each(["https://github.com/O/R", "https://person:private@github.com/O/R.git", "git@github.com:O/R.git",
  "ssh://git@github.com/O/R", "git@github.com-work:O/R.git"])("reads GitHub remote %# without credentials", url => {
  put(".git/config", '[remote "first"]\n url = git@github.com:a/b\n' + remote(url));
  expect(projectUses(folder)).toEqual([{ service: "github", found: "O/R", keys: ["o"], from: ".git/config" }]);
});
it("resolves the shared config and first remote of a worktree", () => {
  put(".git", "gitdir: ../main/.git/worktrees/test\n");
  put("../main/.git/worktrees/test/commondir", "../..");
  put("../main/.git/config", '[remote "upstream"]\n url = git@github.com:One/Repo.git');
  expect(projectUses(folder)[0]?.found).toBe("One/Repo");
});
it("keeps matching keys in order and preserves comments inside strings", () => {
  put(".vercel/repo.json", '{"orgId":"Team","projectId":"Project","projectName":"App"}');
  put("wrangler.jsonc", '{ /* test */ "name":"a//b", // next\n "account_id":"ABC", }');
  put("supabase/config.toml", 'project_id = "local"');
  put("hostinger.json", '{"domain":"My.Site"}');
  expect(projectUses(folder).map(u => [u.service, u.found, u.keys])).toEqual([
    ["vercel", "App", ["team", "project"]], ["cloudflare", "a//b", ["abc"]],
    ["supabase", "local", []], ["hostinger", "My.Site", ["my.site"]]
  ]);
  put("wrangler.toml", "name = 'worker'");
  put("supabase/config.toml", 'project_id = "abcdefghijklmnopqrst"');
  expect(projectUses(folder).slice(1, 3).map(u => u.keys)).toEqual([[], ["abcdefghijklmnopqrst"]]);
  put("supabase/.temp/project-ref", "Ref\n");
  expect(projectUses(folder)[2].keys).toEqual(["ref"]);
});
it("skips links, oversized files and malformed settings", () => {
  put("../outside/project.json", '{"orgId":"Other"}');
  symlinkSync(join(base, "outside"), join(folder, ".vercel"), "junction");
  put("wrangler.json", '{"name":false,"account_id":[]}');
  put("wrangler.toml", "name='big'\n" + " ".repeat(262144));
  put("supabase/config.toml", "project_id = 123");
  expect(projectUses(folder)).toEqual([]);
  expect(projectUses(join(folder, "missing"))).toEqual([]);
});

function profile(service: Service, kind: Profile["kind"] = "own", id = "a"): Profile {
  return { service, kind, id, name: "Work" };
}
const a = profile("github"), b = profile("github", "folder", "b");
it("validates and limits stored profiles", () => {
  expect(cleanProfiles(null)).toEqual([]);
  expect(cleanProfiles([null, {}, { ...a, id: 1 }, { ...a, name: false }, { ...a, name: "a\n" },
    { ...a, kind: "cli" }, { ...a, service: "other" }, { ...a, id: "A" }, a, a, b])).toEqual([a, b]);
  expect(cleanProfiles(Array.from({ length: 205 }, (_, i) => ({ ...a, id: String(i) })))).toHaveLength(200);
});
it("honours explicit picks, key priority, ties and known mismatches", () => {
  const use = { service: a.service, found: "", from: "", keys: ["org", "repo"] };
  const active = { signedIn: true, owns: ["org"], who: "", problem: "" };
  const accounts = { a: active, b: { ...active, owns: ["repo"] } };
  expect(choose([], [a, b], {}, { github: "b" })).toEqual({ github: { profile: b, why: "picked" } });
  expect(choose([use], [a, b], accounts, { github: "gone" }).github).toEqual({ profile: null, why: "none" });
  expect(choose([use], [a, b], { a: active, b: active }, {}).github).toEqual({ profile: null, why: "ambiguous" });
  expect(choose([{ ...use, keys: [] }], [a], accounts, {}).github?.why).toBe("only");
  expect(choose([use], [a], { a: { ...active, owns: [] } }, {}).github?.why).toBe("only");
  expect(choose([use], [a, b], { a: { ...active, signedIn: false }, b: { ...active, owns: ["other"] } }, {}).github)
    .toEqual({ profile: null, why: "none" });
});

const fake = (...out: string[]) => ({
  dir: "cfg", run: vi.fn(async (_program: string, _args: string[], _env: Record<string, string>) => ({ code: 0, out: out.shift() ?? "" })),
  fetch: async () => { throw Error("offline"); }
});
it("isolates CLI configs and handles missing tools", async () => {
  const gh = fake("Me", "Team\nTwo");
  expect((await checkAccount(b, gh)).owns).toEqual(["me", "team", "two"]);
  expect(gh.run.mock.calls[0]).toEqual(["gh", ["api", "user", "--jq", ".login"], { GH_CONFIG_DIR: "cfg" }]);
  expect(await checkAccount(a, { ...fake(), run: async () => null })).toMatchObject({ signedIn: null, problem: "The GitHub CLI is not installed." });
  const v = fake('notice\n{"user":{"id":"U"}}\nend', '{"teams":[{"id":"T","slug":"Slug"}]}');
  expect((await checkAccount(profile("vercel", "folder"), v)).owns).toEqual(["u", "t", "slug"]);
  expect(v.run.mock.calls[1][1]).toEqual(["api", "/v2/teams?limit=100", "--global-config", "cfg"]);
  expect((await checkAccount(profile("cloudflare"), fake("old version"))).signedIn).toBe(true);
  expect((await checkAccount(profile("cloudflare"), fake('{"authenticated":false}'))).signedIn).toBe(false);
  expect((await checkAccount(profile("supabase"), fake('[{"ref":"ABC"}]'))).owns).toContain("abc");
});
const token = "ExampleCredential";
it("checks each API using injected fetch and filters echoed credentials", async () => {
  const replies = {
    github: [{ login: "Me" }, [{ login: "Group" }, { login: token }]],
    vercel: [{ user: { username: "Me" } }, { teams: [{ slug: "Group" }] }],
    cloudflare: [{ result: [{ id: "Group", name: token }] }],
    supabase: [[{ id: "Ref" }], [{ name: "Group" }]],
    hostinger: [[{ domain: "Group" }]]
  };
  for (const service of SERVICES) {
    const p = profile(service, "token");
    const result = await checkAccount(p, { ...fake(), token, fetch: async (_, init) => {
      if (new Headers(init?.headers).get("authorization") !== "Bearer " + token) throw Error();
      return Response.json(replies[service].shift());
    } });
    expect(JSON.stringify(result).toLowerCase().includes(token.toLowerCase())).toBe(false);
    expect(result.owns.includes("group")).toBe(true);
    expect(Object.values(accountEnv(p, "", token))[0] === token).toBe(true);
  }
  expect(accountEnv(a, "cfg")).toEqual({});
  expect(accountEnv(profile("vercel", "folder"), "cfg")).toEqual({ XRAY_VERCEL_DIR: "cfg" });
});
it("distinguishes failed sign-in from network errors", async () => {
  const p = profile("github", "token");
  for (const status of [401, 403]) {
    const result = await checkAccount(p, { ...fake(), token, fetch: async () => new Response(token, { status }) });
    expect(result.signedIn).toBe(false);
  }
  const result = await checkAccount(p, { ...fake(), token, fetch: async () => { throw Error(token); } });
  expect(result.signedIn).toBeNull();
  expect(result.problem.length > 0 && !result.problem.includes(token)).toBe(true);
});

suite("in the app", () => {
  const safe = { on: () => true, lock: (t: string) => Buffer.from(t).toString("base64"), open: (t: string) => Buffer.from(t, "base64").toString() };
  it("isolates ambiguous, signed out and unreadable accounts while other services work", async () => {
    put(".vercel/project.json", '{"orgId":"team_test","projectId":"prj_test"}');
    const storage = { ...safe };
    const c = new Connectors(base, storage);
    vi.spyOn(c, "check").mockResolvedValue();
    const a = c.addToken("vercel", "A", "private-one"), b = c.addToken("vercel", "B", "private-two");
    const g = c.addToken("github", "G", "gh-allowed");
    c.pick(folder, "github", g);
    const accounts = c["accounts"];
    for (const id of [a, b, g]) accounts[id] = { who: id, signedIn: true, owns: [], problem: "" };
    const isolated = async () => {
      const x = await c.envFor(folder);
      expect(x.missing).toEqual(["vercel"]);
      expect(x.clear).toEqual(expect.arrayContaining(["VERCEL_TOKEN", "XRAY_VERCEL_DIR"]));
      expect(x.env).toMatchObject({ GH_TOKEN: "gh-allowed", XRAY_VERCEL_DIR: join(base, "connectors", "nobody") }); // an empty place, not whoever is signed in here
      expect(x.secrets).toEqual(["gh-allowed"]);
      expect(x.words).toEqual(["GitHub: " + g]);
    };
    await isolated();
    c.pick(folder, "vercel", a);
    accounts[a].signedIn = false;
    await isolated();
    accounts[a].signedIn = true;
    storage.open = locked => {
      const token = safe.open(locked);
      if (token === "private-one") throw Error("locked");
      return token;
    };
    await isolated();
  });

  it("clears inherited variables for a signed-out computer account", async () => {
    const c = new Connectors(base, safe);
    vi.spyOn(c, "check").mockResolvedValue();
    c["all"] = () => [{ id: "own-vercel", service: "vercel", name: "This computer", kind: "own" }];
    c["accounts"]["own-vercel"] = { who: "", signedIn: false, owns: [], problem: "" };
    c.pick(folder, "vercel", "own-vercel");
    expect(await c.envFor(folder)).toMatchObject({ missing: ["vercel"], clear: expect.arrayContaining(["VERCEL_TOKEN", "XRAY_VERCEL_DIR"]), secrets: [] });
  });

  it("gives a service without an account nothing that could work, for every service", async () => {
    const c = new Connectors(base, safe);
    vi.spyOn(c, "check").mockResolvedValue();
    vi.spyOn(c, "selection").mockReturnValue({ missing: ["github", "vercel", "supabase", "cloudflare"], active: [] });
    const { env } = await c.envFor(folder);
    expect(env).toMatchObject({ GH_TOKEN: "not-connected-in-x-ray", GH_CONFIG_DIR: join(base, "connectors", "nobody"), GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "", SUPABASE_ACCESS_TOKEN: "not-connected-in-x-ray", CLOUDFLARE_API_TOKEN: "not-connected-in-x-ray" });
  });

  it("lets projects follow a new sign-in only when it is the same person", async () => {
    const c = new Connectors(base, safe), people: Record<string, string> = { "token-alice-1": "alice", "token-alice-2": "alice", "token-bob-11": "bob" };
    vi.stubGlobal("fetch", async (_u: string, o: any) => new Response(JSON.stringify({ login: people[o.headers.Authorization.slice(7)] })));
    try {
      const one = await c.adopt("github", "Work", "token-alice-1", true, "chrome-work");
      c.pick(folder, "github", one.profile!);
      const two = await c.adopt("github", "Work", "token-alice-2", true, "chrome-work");
      expect(c.picked(folder, "github")).toBe(two.profile);
      await c.adopt("github", "Work", "token-bob-11", true, "chrome-work");
      expect(c.selection(folder).missing).toContain("github"); // the only account there is, but not the one that was chosen
      const other = join(base, "by-browser"); mkdirSync(join(other, ".git"), { recursive: true });
      c.useBrowser(other, "chrome-work"); c.pick(folder, "github", (c as any).saved.profiles.at(-1).id);
      await c.adopt("github", "Work", "token-alice-1", true, "chrome-work");
      expect([c.selection(folder).active, c.selection(other).active].flat().filter((p) => p.service === "github")).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("restarts once after the last answer, only for a live lead with new access", () => {
    const active: Profile[] = [{ id: "v", service: "vercel", kind: "own", name: "V" }];
    const initial: Service[] = ["github", "vercel"];
    expect(restartForAccounts(initial, { missing: ["github"], active }, true, false)).toBe(false);
    const ready = { missing: [], active };
    expect(restartForAccounts(initial, ready, true, true)).toBe(false);
    expect(restartForAccounts(initial, ready, false, false)).toBe(false);
    expect(restartForAccounts(initial, ready, true, false)).toBe(true);
    expect(restartForAccounts([], ready, true, false)).toBe(false);
    expect(restartForAccounts(initial, { missing: [], active: [] }, true, false)).toBe(false);
  });

  it("hides a secret in the terminal, also when it arrives in pieces", async () => {
    let out = ""; const put = hider(["tok_1234567890"], (d) => { out += d; });
    put("a tok_1234567890 b tok_12"); put("34567890 c"); put(" tok_"); await new Promise((r) => setTimeout(r, 350)); put("x");
    expect(out).toBe("a [hidden] b [hidden] c tok_x");
  });
  it("never uses a saved profile that pretends to be a GitHub account, and leaves missing services open", async () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-conn-")), project = join(dir, "p");
    mkdirSync(join(project, "supabase", ".temp"), { recursive: true }); writeFileSync(join(project, "supabase", ".temp", "project-ref"), "abcdefghijklmnopqrst");
    writeFileSync(join(dir, "connectors.json"), JSON.stringify({ profiles: [{ id: "gh-alice", service: "cloudflare", name: "alice", kind: "token" }, 5], tokens: { x: 3 }, picked: { a: { github: 4 } } }));
    const c = new Connectors(dir, safe); (c as unknown as { check: () => Promise<void> }).check = async () => {};
    expect(c.get("gh-alice")).toBeNull();
    expect((await c.envFor(project)).missing).toEqual(["supabase"]);
    c.pick(project, "supabase", NO_ONE); expect(await c.envFor(project)).toMatchObject({ env: {}, missing: [], clear: expect.arrayContaining(["SUPABASE_ACCESS_TOKEN"]) });
    rmSync(dir, { recursive: true, force: true });
  });
  const wide = (c: Connectors) => c as unknown as { accounts: Record<string, any>; saved: { known: Record<string, any>; tokens: Record<string, string> }; people: Profile[]; all: () => Profile[] };
  it("keeps an account that was confirmed when the service cannot be reached, also after a new start", async () => {
    let up = true; vi.stubGlobal("fetch", async () => { if (!up) throw Error("offline"); return Response.json({ user: { username: "alice", id: "u1" }, teams: [] }); });
    try {
      const make = () => { const c = new Connectors(base, safe); (c as any).run = async () => null; const all = wide(c).all.bind(c); wide(c).all = () => all().filter((p) => p.kind !== "own"); return c; };
      const first = make(), id = first.addToken("vercel", "Work", "token-alice", "chrome-work"); first.useBrowser(folder, "chrome-work"); await first.check();
      expect(first.selection(folder).active.map((p) => p.id)).toEqual([id]);
      up = false; const second = make(); await second.check();
      expect(second.selection(folder)).toMatchObject({ missing: [], active: [{ id }] }); expect(second.view([]).profiles[0]).toMatchObject({ signedIn: true, who: "alice" });
      vi.stubGlobal("fetch", async () => new Response("", { status: 403 })); await second.check();
      expect(second.selection(folder).active).toEqual([]);
      vi.stubGlobal("fetch", async () => new Response("", { status: 401 })); await second.check(); vi.stubGlobal("fetch", async () => { throw Error("offline"); });
      const third = make(); await third.check(); expect(third.selection(folder).active).toEqual([]); // what was refused is not signed in because nobody answers
    } finally { vi.unstubAllGlobals(); }
  });
  it("takes another sign-in of the same person for one that is refused, and never somebody else's", () => {
    const c = new Connectors(base, safe), x = wide(c), one = c.addToken("vercel", "A", "token-one", "chrome-work"), two = c.addToken("vercel", "B", "token-two");
    const all = x.all.bind(c); x.all = () => all().filter((p) => p.kind !== "own"); put(".vercel/project.json", '{"orgId":"team_x","projectId":"prj"}');
    c.useBrowser(folder, "chrome-work"); x.saved.known[one] = { who: "alice", owns: [], at: 1 }; x.accounts[one] = { signedIn: false, who: "", owns: [], problem: "" };
    x.accounts[two] = { signedIn: true, who: "bob", owns: ["team_x"], problem: "" }; expect(c.selection(folder)).toEqual({ missing: ["vercel"], active: [] });
    x.accounts[two].who = "alice"; expect(c.selection(folder)).toMatchObject({ missing: [], active: [{ id: two }] });
    delete x.saved.tokens[two]; expect(c.selection(folder).active).toEqual([]); // the sign-in of the computer may be allowed more than the key was
  });
  it("gives a worktree the accounts of its project, but not a folder that only claims to be one", () => {
    const c = new Connectors(base, safe), id = c.addToken("github", "Work", "token-git", "chrome-work"), tree = join(base, "tree"), fake = join(base, "fake"), git = join(folder, ".git", "worktrees", "tree");
    wide(c).accounts[id] = { signedIn: true, who: "alice", owns: ["o"], problem: "" }; c.useBrowser(folder, "chrome-work");
    for (const d of [tree, fake, git]) mkdirSync(d, { recursive: true });
    writeFileSync(join(git, "commondir"), "../.."); writeFileSync(join(git, "gitdir"), join(tree, ".git")); for (const d of [tree, fake]) writeFileSync(join(d, ".git"), `gitdir: ${realpathSync.native(git)}`); // as Git does
    expect(c.browserOf(tree)).toBe("chrome-work"); expect(c.selection(tree).active.map((p) => p.id)).toEqual([id]);
    expect(c.browserOf(fake)).toBeNull(); expect(c.selection(fake).active.filter((p) => p.browser)).toEqual([]);
    c.pick(tree, "vercel", NO_ONE); expect(c.browserOf(tree)).toBe("chrome-work"); expect(c.picked(folder, "vercel")).toBeUndefined();
    // the drive of the project is not there for a while: nothing is forgotten
    renameSync(folder, `${folder}-away`); expect(c.picked(tree, "vercel")).toBe(NO_ONE); renameSync(`${folder}-away`, folder); expect(c.browserOf(tree)).toBe("chrome-work"); expect(c.picked(tree, "vercel")).toBe(NO_ONE);
    // another folder at the place of a worktree that is gone gets nothing of it, also after a new start
    rmSync(git, { recursive: true, force: true }); const later = new Connectors(base, safe); expect(later.browserOf(tree)).toBeNull(); expect(later.picked(tree, "vercel")).toBeUndefined();
    const child = join(base, "child"), of = join(tree, ".git", "worktrees", "child"), last = new Connectors(base, safe); rmSync(join(tree, ".git")); for (const d of [child, of]) mkdirSync(d, { recursive: true });
    writeFileSync(join(of, "commondir"), "../.."); writeFileSync(join(of, "gitdir"), join(child, ".git")); writeFileSync(join(child, ".git"), `gitdir: ${of}`); expect(last.browserOf(child)).toBeNull(); // nor does a worktree of that other project
    mkdirSync(git, { recursive: true });
    // chosen by a link to the same place
    const other = new Connectors(join(base, "other"), safe), link = join(base, "link"), again = join(base, "again"), notes = join(folder, ".git", "worktrees", "again"); symlinkSync(folder, link, "junction");
    for (const d of [again, notes]) mkdirSync(d, { recursive: true }); writeFileSync(join(notes, "commondir"), "../.."); writeFileSync(join(notes, "gitdir"), join(again, ".git")); writeFileSync(join(again, ".git"), `gitdir: ${notes}`);
    other.useBrowser(link, "chrome-work"); expect(other.browserOf(again)).toBe("chrome-work");
  });
});

it("does not take a program that failed for a sign-out", async () => {
  const p = profile("vercel", "folder"), says = (err: string) => checkAccount(p, { ...fake(), run: async () => ({ code: 1, out: "", err }) });
  expect((await says("request to https://api.vercel.com failed, reason: getaddrinfo ENOTFOUND")).signedIn).toBeNull();
  expect((await says("Error: Not authorized. Run vercel login: You are not logged in")).signedIn).toBe(false);
});
