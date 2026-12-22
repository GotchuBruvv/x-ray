import type { Builds } from "@xray/remote";
import type { TermInfo } from "./terminals.ts";
import type { Limit } from "./limits.ts";

export function phoneBuilds(terms: TermInfo[], usage: Limit[], paused = new Set<string>(), projects: Builds["projects"] = []): Builds {
  const builds = terms.filter(t => t.plan).slice(0, 8).map(t => {
    const p = t.progress, goals = p?.goals ?? [], tasks = p?.tasks ?? [];
    const all = [...goals, ...tasks];
    const share = all.length ? Math.round(100 * all.filter(x => x.state === "done").length / all.length) : 0;
    const items = (list: typeof goals) => list.slice(0, 60).map(({ text, state, who }) => ({ text, state, who }));
    const running = t.exit === null;
    return {
      id: t.id, title: t.title, project: t.folder.split(/[\\/]/).filter(Boolean).pop() ?? "",
      running, agent: t.plan?.lead?.agent, helpers: (t.plan?.workers ?? []).map(w => w.agent), paused: running && paused.has(t.id),
      now: p?.now ?? "", share, goals: items(goals), tasks: items(tasks),
      asking: running && (t.asking || p?.ask === "plan"), waitUntil: t.waitUntil, auto: !!t.plan?.auto,
    };
  });
  const limits = usage.map(({ agent, name, used, resetsAt }) => ({ agent, name, used, resetsAt }));
  return { builds, limits, projects };
}

export function throttleBuilds(send: () => void) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      send();
    }, 1000);
  };
}
