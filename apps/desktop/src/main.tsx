import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { restoreAppearance } from "./lib/appearance";
import "./styles/app.css";

restoreAppearance(document.documentElement.dataset, localStorage);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
