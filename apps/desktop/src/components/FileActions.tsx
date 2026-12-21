import { useEffect, useState } from "react";
import type { GraphState } from "@xray/graph";
import { api, hasBridge } from "../lib/api";
import { FILES_APP, MAC } from "../lib/os";
import { DiffButton } from "./DiffButton";

/** Full path of a file on the map, or of the folder a group of files stands for. Null when there is nothing to open. */
export function nodePath(state: GraphState, id: string): string | null {
  if (id.startsWith("file:") && !id.startsWith("file:import:")) {
    const path = id.slice(5);
    return /^([a-z]:[\\/]|\\\\|\/)/i.test(path) ? path : null;
  }
  if (id.startsWith("dir:")) {
    const child = [...state.nodes.values()].find((n) => n.type === "file" && n.sublabel === id.slice(4));
    const path = child && nodePath(state, child.id);
    return path ? path.replace(/[\\/][^\\/]*$/, "") : null;
  }
  return null;
}

/** Show in Explorer, view changes and copy path, for the menu on the map and for the details panel. */
export function FileActions({ path, folder = false, demo = false }: { path: string; folder?: boolean; demo?: boolean }) {
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [path]);
  if (demo) return <p className="note-line">These are made-up files, so there is nothing to open.</p>;
  if (!hasBridge) return null;
  const reveal = async () => {
    const r = await api.revealPath(path).catch(() => null);
    setNote(r === "shown" ? "" : r === "gone" ? "It was moved or deleted. Opened the closest folder that is left." : "X-RAY can only open folders it is allowed to watch. You can add this one in Settings.");
  };
  const copy = () => navigator.clipboard.writeText(MAC ? path : path.replace(/\//g, "\\")).then(() => setNote("Path copied."), () => setNote("Could not copy the path."));
  return (
    <div className="actions">
      <button className="btn small" onClick={() => void reveal()}>{folder ? "Open folder" : `Show in ${FILES_APP}`}</button>
      {!folder && <DiffButton path={path} />}
      <button className="btn small" onClick={() => void copy()}>Copy path</button>
      {note && <p className="note-line" role="status">{note}</p>}
    </div>
  );
}
