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
// the graph and timeline are drawn on canvas, which does not wait for fonts by itself
for (const f of ["Geist Variable", "Geist Mono Variable"]) void document.fonts.load(`12px "${f}"`);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
