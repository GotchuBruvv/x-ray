import { movePanel, type HomeWidgets } from "../lib/layout";
import { LinkIcon } from "./LinkIcon";

export const PANELS: Record<keyof HomeWidgets, string> = {
  actions: "Quick actions", activeBuilds: "Active builds", limits: "Live limits", earlier: "Carry on",
  schedules: "Upcoming schedules", recordings: "Saved recordings", watching: "Watching summary",
};

/** Which panels Home shows, and in what order. The same list stands on Home and in Settings. */
export function PanelChooser({ widgets, order, onToggle, onOrder }: { widgets: HomeWidgets; order: (keyof HomeWidgets)[]; onToggle: (k: keyof HomeWidgets) => void; onOrder: (order: (keyof HomeWidgets)[]) => void }) {
  return <ul className="panel-chooser">{order.map((k, i) => <li key={k}>
    <label className="filter-row">
      <input type="checkbox" className="sr-only" checked={widgets[k]} onChange={() => onToggle(k)} />
      <span className={"check " + (widgets[k] ? "on" : "")} aria-hidden="true" /><span>{PANELS[k]}</span>
    </label>
    <button type="button" className="move-btn" aria-label={`Move ${PANELS[k]} up`} title="Move up" disabled={i === 0} onClick={() => onOrder(movePanel(order, k, -1))}><LinkIcon name="up" size={15} /></button>
    <button type="button" className="move-btn" aria-label={`Move ${PANELS[k]} down`} title="Move down" disabled={i === order.length - 1} onClick={() => onOrder(movePanel(order, k, 1))}><LinkIcon name="down" size={15} /></button>
  </li>)}</ul>;
}
