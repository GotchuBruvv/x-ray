import { useEffect, useState } from "react";

/** What is left of the page while the keyboard is open: where it starts and how high it is. */
export type Visible = { top: number; height: number };
type View = { scale: number; height: number; offsetTop: number };

/**
 * Safari keeps the page as high as before when the keyboard opens, and may push it up as well. Null while nothing has to give way.
 * Standalone Safari can report a shorter page even with the keyboard closed, so only a field that is being typed in counts.
 */
export function visibleWhile(typing: boolean, view: View, page: number): Visible | null {
  return typing && Math.abs(view.scale - 1) < 0.02 && page - view.height > 100 ? { top: Math.max(0, Math.round(view.offsetTop)), height: Math.round(view.height) } : null;
}

/** Follows what is really visible in a browser; in the apps the system does this. */
export function useVisible(web: boolean): Visible | null {
  const [now, set] = useState<Visible | null>(null);
  useEffect(() => {
    const v = web ? window.visualViewport : null;
    if (!v) return;
    let later: ReturnType<typeof setTimeout> | undefined, settled: ReturnType<typeof setTimeout>[] = [], was: Visible | null = null, tall = { width: 0, height: 0 };
    const field = () => { const e = document.activeElement; return e instanceof HTMLElement && e.matches("input, textarea, [contenteditable=true]") ? e : null; };
    // Safari sometimes makes innerHeight as short as the visible part when the keyboard opens again, so the height without a keyboard is remembered.
    const page = () => {
      const width = document.documentElement.clientWidth;
      if (width !== tall.width) tall = { width, height: 0 };
      if (!field()) tall.height = Math.max(tall.height, window.innerHeight);
      return Math.max(tall.height, window.innerHeight);
    };
    const put = () => {
      const next = visibleWhile(!!field(), v, page());
      if (next?.top === was?.top && next?.height === was?.height) return;
      const opened = next && next.height !== was?.height, closed = was && !next;
      was = next;
      set(next);
      if (opened) requestAnimationFrame(() => requestAnimationFrame(() => field()?.scrollIntoView({ block: "nearest" }))); // it may have been where the keyboard is now
      if (closed) window.scrollTo(0, 0); // Safari can leave the page pushed up
    };
    // A tap on a button takes the focus away before the button hears of it. If everything moved at once, the finger would miss.
    const measure = () => { clearTimeout(later); if (field()) put(); else later = setTimeout(put, 180); };
    const focused = () => { measure(); settled.forEach(clearTimeout); settled = [400, 1000].map((ms) => setTimeout(measure, ms)); }; // the last change of the size can come without an event
    page();
    v.addEventListener("resize", measure);
    v.addEventListener("scroll", measure);
    document.addEventListener("focusin", focused);
    document.addEventListener("focusout", measure);
    return () => {
      clearTimeout(later);
      settled.forEach(clearTimeout);
      v.removeEventListener("resize", measure);
      v.removeEventListener("scroll", measure);
      document.removeEventListener("focusin", focused);
      document.removeEventListener("focusout", measure);
    };
  }, [web]);
  return now;
}

/** For a button beside a text box: a press leaves the keyboard open. */
export const keepsKeyboard = (web: boolean) => web ? { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() } as object : {};
