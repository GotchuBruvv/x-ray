/** Models of one app. Those of OpenCode are grouped by the service they come from. */
export function ModelSelect({ models = [], value, onChange, label, usual = "Its usual model" }: { models?: { id: string; name: string }[]; value: string; onChange: (id: string) => void; label: string; usual?: string }) {
  const groups = new Map<string, typeof models>();
  for (const m of models) { const at = m.id.indexOf("/"), by = at > 0 ? m.id.slice(0, at) : ""; groups.set(by, [...(groups.get(by) ?? []), m]); }
  const row = (m: { id: string; name: string }) => <option key={m.id} value={m.id}>{m.name.replace(/^[^:]+: /, "")}</option>;
  return (
    <select className="btn small model-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{usual}</option>{value && !models.some((m) => m.id === value) && <option>{value}</option>}
      {groups.size > 1 || (groups.size === 1 && !groups.has("")) ? [...groups].map(([by, list]) => <optgroup key={by} label={by === "opencode" ? "OpenCode (free)" : by}>{list.map(row)}</optgroup>) : models.map(row)}
    </select>
  );
}
