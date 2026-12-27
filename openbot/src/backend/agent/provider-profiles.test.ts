import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { Effect, Exit, Scope } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentClient } from "../agent-client";
import { ProviderAccountStore } from "./provider-account-store";
import { ProviderAccounts, type ProviderAccountsHost } from "./provider-accounts";

let root: string;
let folder: string;
let file: string;
let store: ProviderAccountStore;
const run = Effect.runPromise;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "profile-rings-"));
  folder = join(root, "existing");
  file = join(root, "accounts.json");
  await mkdir(folder);
  store = new ProviderAccountStore(file, join(root, "managed"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("loads old accounts and preserves a renamed link across restarts", async () => {
  const old = { provider: "claude", id: "a0123456789abcdef", label: null };
  await writeFile(file, JSON.stringify({ version: 1, accounts: [old], defaultLabels: {} }));
  await run(store.load());
  expect(store.list()).toEqual([old]);
  const account = await run(store.link("claude", folder, "Work"));
  expect(account?.id).toMatch(/^a[0-9a-f]{16}$/);
  await run(store.rename("claude", account!.id, "Mine"));
  const next = new ProviderAccountStore(file, join(root, "managed"));
  await run(next.load());
  expect(await run(next.link("claude", folder + sep, "Work"))).toEqual({ ...account, label: "Mine" });
  expect(next.list()).toHaveLength(2);
});

it.each(["claude", "codex"] as const)("checks %s usage in place and forgets without logout", async (provider) => {
  const scope = Scope.makeUnsafe();
  const signInVariables = vi.fn(() => ({}));
  const usage = vi.fn(() => Effect.succeed({ limits: [] }));
  const client = {} as AgentClient;
  const authenticate = vi.fn(() => Effect.succeed({ client, account: { type: "chatgpt" } }));
  const host = {
    scope: () => scope,
    cli: () => ({ executable: join(root, "fake"), version: "2.1.310" }),
    defaultSignedOut: () => false,
    defaultUsesApiKey: () => false,
    accountKey: () => null,
    apiKey: () => null,
    signInTemp: () => undefined,
    signInVariables,
    authenticate,
    readUsage: usage,
    readModels: () => Effect.succeed(null),
    resetCredits: () => null,
    stopClient: () => Effect.void,
    stopAgentClients: () => Effect.void,
    changed: vi.fn(),
    redact: (text: string) => text,
  } as unknown as ProviderAccountsHost;
  const accounts = new ProviderAccounts(store, host);
  const list = [{ provider, folder, name: "Work" }];
  const marker = join(folder, "marker");
  await writeFile(marker, "keep");
  try {
    await run(accounts.linkProfiles(list));
    await run(accounts.linkProfiles(list));
    await vi.waitFor(() => expect(accounts.rows(provider, null, null)?.[1]?.state).toBe("connected"));
    const variable = provider === "claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME";
    expect(authenticate).toHaveBeenCalledWith(provider, expect.anything(), { [variable]: folder }, true);
    expect(usage).toHaveBeenCalledTimes(1);
    expect(host.changed).toHaveBeenCalled();
    const id = store.list()[0]!.id;
    await run(accounts.remove(provider, id));
    expect(signInVariables).not.toHaveBeenCalled();
    expect(await readFile(marker, "utf8")).toBe("keep");
    const next = new ProviderAccountStore(file, join(root, "managed"));
    await run(next.load());
    expect(await run(next.link(provider, folder, "Work"))).toBeNull();
    expect(next.list()).toEqual([]);
  } finally {
    await run(Scope.close(scope, Exit.void));
  }
});

it("ignores invalid profiles and leaves an unreadable account list alone", async () => {
  const accounts = new ProviderAccounts(store, {} as ProviderAccountsHost);
  const valid = { provider: "claude" as const, folder, name: "Work" };
  const marker = join(root, "file");
  await writeFile(marker, "keep");
  await run(
    accounts.linkProfiles([
      { ...valid, folder: marker },
      { ...valid, folder: "." },
      { ...valid, folder: join(root, "missing") },
      { ...valid, name: "x".repeat(1025) },
      { ...valid, provider: "other" as "claude" },
    ]),
  );
  expect(store.list()).toEqual([]);
  const invalid = JSON.stringify({
    version: 1,
    defaultLabels: {},
    accounts: [{ id: "a0123456789abcdef", provider: "claude", label: null, folder: "relative" }],
  });
  await writeFile(file, invalid);
  await run(store.load());
  expect(store.readOnly).toBe(true);
  await run(accounts.linkProfiles([valid]));
  expect(await readFile(file, "utf8")).toBe(invalid);
});

it("drops a profile that X-RAY no longer lists, keeps its folder and lets it return", async () => {
  const accounts = new ProviderAccounts(store, {
    changed: () => {},
    stopAgentClients: () => Effect.void,
  } as unknown as ProviderAccountsHost);
  await run(store.link("codex", folder, "Work"));
  await writeFile(join(folder, "marker"), "keep");
  await run(accounts.linkProfiles([]));
  expect(store.list()).toHaveLength(0);
  expect(await readFile(join(folder, "marker"), "utf8")).toBe("keep");
  expect(await run(store.link("codex", folder, "Work"))).not.toBeNull();
});

it("leaves a found profile out of accounts that already take turns", async () => {
  await run(store.setPool("claude", { leftOut: [], strategy: "fillFirst" }));
  const account = await run(store.link("claude", folder, "Work"));
  expect(store.pool("claude")?.leftOut).toEqual([account!.id]);
});
