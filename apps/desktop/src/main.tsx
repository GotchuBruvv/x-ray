import { api, embedded, hasBridge } from "./lib/api";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { restoreAppearance } from "./lib/appearance";
import "@fontsource-variable/big-shoulders/opsz.css";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles/app.css";

if (/^Mac/.test(navigator.platform)) document.documentElement.dataset.os = "mac";
restoreAppearance(document.documentElement.dataset, localStorage);
if (embedded) {
  const theme = (v: string | null) => {
    if (v === "dark" || v === "light") document.documentElement.dataset.theme = v;
  };
  theme(new URLSearchParams(location.search).get("theme"));
  if (hasBridge) api.onTheme(theme);
}
// the graph and timeline are drawn on canvas, which does not wait for fonts by itself
for (const f of ["Geist Variable", "Geist Mono Variable"]) void document.fonts.load(`12px "${f}"`);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
// the clock of everything that blinks, see data-beat in app.css
const root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)");
setInterval(() => root.toggleAttribute("data-beat", !root.hasAttribute("data-beat") && !document.hidden && !still.matches && root.dataset.motion !== "reduced" && !!document.querySelector(".dot.live, .icon-tile.live, .swatch.live, .seg-doing")), 700);
