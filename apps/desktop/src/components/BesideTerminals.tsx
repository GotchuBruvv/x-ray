import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { api, type TermInfo } from "../lib/api";
import { useTitles } from "../lib/profiles";
import { choiceBrand, choiceFrom, choiceKey, choiceModel, choiceModels, choiceName, choices, choiceSeat, keepModel } from "../lib/choices";
import { logoStyle } from "../lib/logos";
import type { Seat } from "../../../../packages/engine/src/seat";
import { ModelSelect } from "./ModelSelect";
import { ProviderIcon } from "./Icon";
import type { Models } from "./WorkerPicker";

const plain = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
/** The terminals that the person opened beside a build. */
export const besideOf = (terms: TermInfo[], build: TermInfo) => build.plan && build.exit === null ? terms.filter((t) => t.beside && t.folder === build.folder) : [];

/** Ctrl+V, also with Shift, and Shift+Insert. By the letter and not by its place, for keyboards of other countries. On a Mac, Cmd+V pastes already and Ctrl+V belongs to the program. */
export const pastes = (e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "key">, mac = /Mac/.test(globalThis.navigator?.platform ?? "")) => !mac && !e.altKey && !e.metaKey && (e.ctrlKey ? e.key.toLowerCase() === "v" : e.shiftKey && e.key === "Insert");

/** One terminal, live. */
export function TermScreen({ id, hidden, hold }: { id: string; hidden?: boolean; hold?: MutableRefObject<{ focus(): void } | null> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const css = getComputedStyle(document.documentElement), c = (n: string) => css.getPropertyValue(n).trim();
    const t = new Terminal({ fontFamily: '"Geist Mono Variable", Consolas, monospace', fontSize: 12, lineHeight: 1.2, cursorBlink: true, scrollback: 8000, theme: { background: c("--bg"), foreground: c("--text"), cursor: c("--text"), selectionBackground: "#7d7d7866" } });
    if (hold) hold.current = t;
    const fit = new FitAddon();
    t.loadAddon(fit); t.open(box.current!);
    let at = -1, gone = false; const early: [string, number][] = [];
    const put = (d: string, end: number) => { const fresh = end - at; if (fresh > 0) { t.write(fresh >= d.length ? d : d.slice(-fresh)); at = end; } };
    const off = api.onTerm((of, d, end) => { if (of !== id) return; if (at >= 0) put(d, end); else early.push([d, end]); });
    void api.termText(id).then((x) => { if (gone) return; t.write(x.text); at = x.end; for (const [d, end] of early) put(d, end); });
    const typed = t.onData((d) => void api.termWrite(id, d));
    t.attachCustomKeyEventHandler((e) => { if (e.type === "keydown" && e.ctrlKey && !e.altKey && e.code === "KeyC" && t.hasSelection()) { void navigator.clipboard.writeText(t.getSelection()); t.clearSelection(); return false; }
      return !pastes(e); }); // xterm would send ^V to the program, and the page would never paste
    // Without text there is a picture at most: then the program gets the key and looks for itself, as Claude Code does.
    const pasted = (e: ClipboardEvent) => { if (!e.clipboardData?.getData("text/plain")) { e.preventDefault(); e.stopImmediatePropagation(); void api.termWrite(id, "\x16"); } };
    const node = box.current!; node.addEventListener("paste", pasted, true);
    const size = () => { if (!box.current?.clientWidth) return; fit.fit(); void api.termResize(id, t.cols, t.rows); };
    const ro = new ResizeObserver(size); ro.observe(box.current!);
    size(); t.focus();
    return () => { gone = true; off(); typed.dispose(); node.removeEventListener("paste", pasted, true); ro.disconnect(); if (hold?.current === t) hold.current = null; t.dispose(); };
  }, [id]);
  return <div className="term-box" ref={box} hidden={hidden} data-term={id} onKeyDown={(e) => e.stopPropagation()} />;
}

/** Kept while the person looks at another page. */
const chosen = new Map<string, { at: string; both: boolean }>();
export interface BesideView { adding: boolean; setAdding: (on: boolean) => void; /** the terminal beside the lead that is shown */ side: TermInfo | undefined; lead: boolean; both: boolean; show: (id: string | null) => void; setBoth: (on: boolean) => void; opened: (id: string | null) => void }
/** Which terminals of a build are on the screen: the lead, another one, or both. */
export function useBeside(build: string, sides: TermInfo[]): BesideView {
  const [adding, setAdding] = useState(false), [view, setView] = useState(() => chosen.get(build) ?? { at: sides.at(-1)?.id ?? "", both: true });
  useEffect(() => { chosen.set(build, view); }, [build, view]);
  const at = sides.find((t) => t.id === view.at), side = at ?? (view.both ? sides.at(-1) : undefined);
  return {
    adding, setAdding, side, lead: view.both || !side, both: view.both,
    show: (id) => setView((v) => ({ at: id ?? "", both: id === null ? false : v.both })),
    setBoth: (both) => setView((v) => ({ ...v, both })),
    opened: (id) => { setAdding(false); if (id) setView((v) => ({ ...v, at: id })); },
  };
}

const STATE = { todo: "To do", doing: "Working", done: "Done", blocked: "Stuck" };
export function SideTabs({ build, sides, view, say }: { build: TermInfo; sides: TermInfo[]; view: BesideView; say: (m: string) => void }) {
  const [closing, setClosing] = useState("");
  const close = async (id: string) => { setClosing(id); try { await api.termClose(id); } catch (e) { say(plain(e)); } setClosing(""); };
  return <div className="side-terms" role="group" aria-label="Terminals of this build">
    <button type="button" aria-pressed={view.lead} onClick={() => view.show(null)}><ProviderIcon provider={build.agent ?? ""} size={16} />{build.name || build.title}<small>leads</small></button>
    {sides.map((t) => { const task = build.progress?.tasks.find((x) => x.id === t.beside!.task), name = t.name || t.title; return <span key={t.id} className="side-term">
      <button type="button" aria-pressed={view.side?.id === t.id} title={task ? `${task.text}\n${task.note}` : name} onClick={() => view.show(t.id)}>{t.beside!.agent ? <ProviderIcon provider={t.beside!.agent} size={16} /> : <span className={"dot " + (t.exit === null ? "live" : "")} />}{name}<small>{t.asking ? "asks you" : t.exit !== null ? "ended" : task ? STATE[task.state] : ""}</small></button>
      <button type="button" className="tab-close" aria-label={`Close ${name}`} disabled={closing === t.id} onClick={() => void close(t.id)}>×</button></span>; })}
    <button type="button" className="side-both" aria-pressed={view.both} onClick={() => view.setBoth(!view.both)}>Show both</button>
  </div>;
}

/** What the new terminal is for, and who works in it. */
export function SideForm({ build, agents, models, say, onDone }: { build: TermInfo; agents: Seat[]; models: Models; say: (m: string) => void; onDone: (id: string | null) => void }) {
  const [who, setWho] = useState(""), [model, setModel] = useState(""), [text, setText] = useState(""), [busy, setBusy] = useState(false), title = useTitles(), seat = who ? choiceFrom(who) : null;
  const open = async () => {
    setBusy(true);
    try { const id = await api.termBeside({ id: build.id, text: text.trim(), who: seat ? { ...choiceSeat(seat), model } : null }); if (id) onDone(id); } catch (e) { say(plain(e)); } finally { setBusy(false); }
  };
  return <form className="side-form" aria-label="Another terminal" onSubmit={(e) => { e.preventDefault(); void open(); }}>
    <div className="actions">
      <select className="btn small logos" style={logoStyle(seat && choiceBrand(seat))} aria-label="What runs in it" value={who} onChange={(e) => { setWho(e.target.value); setModel(e.target.value ? choiceModel(choiceFrom(e.target.value), models) : ""); }}>
        <option value="">Plain terminal</option>{choices(agents, models).map((s) => <option key={choiceKey(s)} value={choiceKey(s)} style={logoStyle(choiceBrand(s))}>{choiceName(s, title)}</option>)}
      </select>
      {seat && <ModelSelect agent={seat.agent} models={choiceModels(seat, models)} must={!!seat.service} value={model} onChange={(id) => { keepModel(seat, id); setModel(id); }} label="Its model" />}
    </div>
    <input autoFocus aria-label="What it is for" value={text} maxLength={400} onChange={(e) => setText(e.target.value)} placeholder={seat ? "Its task, such as: write the tests for the cart" : "What you do there, such as: run the shop"} />
    <p className="muted">It becomes a task of this build, and its state is followed there. The lead can read what this terminal shows; keys that X-RAY recognises are blacked out.</p>
    <div className="actions"><button className="btn small primary" disabled={busy || (!!seat?.service && !model)}>{busy ? "Opening..." : "Open it"}</button><button type="button" className="btn ghost small" onClick={() => onDone(null)}>Cancel</button></div>
  </form>;
}
