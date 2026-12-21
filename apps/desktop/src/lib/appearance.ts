/** Appearance choices, kept on this computer and applied before the first paint. */
const OPTIONS = { theme: ["dark", "light"], contrast: ["normal", "high"], motion: ["full", "reduced"] } as const;
type Store = Pick<Storage, "getItem" | "setItem">;

const valid = (k: string, v: string | null): v is string => !!v && Object.hasOwn(OPTIONS, k) && (OPTIONS[k as keyof typeof OPTIONS] as readonly string[]).includes(v);

export function saveAppearance(k: string, v: string, data: Record<string, string | undefined>, store: Store) {
  if (!valid(k, v)) return;
  data[k] = v;
  try { store.setItem(`appearance.${k}`, v); } catch { /* storage unavailable: applies until the app closes */ }
}

export function restoreAppearance(data: Record<string, string | undefined>, store: Store) {
  for (const k of Object.keys(OPTIONS)) {
    try { const v = store.getItem(`appearance.${k}`); if (valid(k, v)) data[k] = v; } catch { /* keep defaults */ }
  }
}
