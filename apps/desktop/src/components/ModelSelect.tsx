import { logoStyle, modelBrand, serviceName } from "../lib/logos";

/** Models of one app, each with the logo of whom it comes from. Those of OpenCode are grouped by service. */
export function ModelSelect({ agent, models = [], value, onChange, label, usual = "Its usual model", must = false }: { agent: string; models?: { id: string; name: string }[]; value: string; onChange: (id: string) => void; label?: string; usual?: string; /** one of the models has to be chosen */ must?: boolean }) {
  const groups = new Map<string, typeof models>();
  for (const m of models) { const at = m.id.indexOf("/"), by = at > 0 ? m.id.slice(0, at) : ""; groups.set(by, [...(groups.get(by) ?? []), m]); }
  const row = (m: { id: string; name: string }) => <option key={m.id} value={m.id}>{m.name.replace(/^[^:]+: /, "")}</option>;
  return (
    <select className="btn small model-select logos" style={logoStyle(modelBrand(agent, value))} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {(!must || !value) && <option value="" style={logoStyle(agent)}>{must ? "Choose a model" : usual}</option>}{value && !models.some((m) => m.id === value) && <option value={value}>{value}</option>}
      {groups.size > 1 || (groups.size === 1 && !groups.has("")) ? [...groups].map(([by, list]) => <optgroup key={by} style={logoStyle(modelBrand(agent, `${by}/`))} label={by === "opencode" ? "OpenCode (free)" : serviceName(by)}>{list.map(row)}</optgroup>) : models.map(row)}
    </select>
  );
}
