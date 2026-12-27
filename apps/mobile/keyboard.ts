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
    let later: ReturnType<typeof setTimeout> | undefined, settled: ReturnType<typeof setTimeout>[] = [], was: Visible | null = null, focusedAt = 0;
    const wide = () => document.documentElement.clientWidth, field = () => { const e = document.activeElement; return e instanceof HTMLElement && e.matches("input, textarea, [contenteditable=true]") ? e : null; };
    // Safari sometimes makes innerHeight as short as the visible part when the keyboard opens again, so the height without a keyboard is remembered.
    let tall = { width: wide(), height: window.innerHeight };
    const page = (still: boolean) => {
      if (field()) { if (wide() !== tall.width) tall = { width: wide(), height: was ? Infinity : window.innerHeight }; } // turned round while typing: the keyboard is still open
      else tall = { width: wide(), height: still || wide() !== tall.width || tall.height === Infinity ? window.innerHeight : Math.max(tall.height, window.innerHeight) }; // while the keyboard closes the page can be short for a moment
      return Math.max(tall.height, window.innerHeight);
    };
    const put = (still = false) => {
      const e = field(), next = visibleWhile(!!e, v, page(still));
      if (next?.top === was?.top && next?.height === was?.height) return;
      const opened = next && (!was || next.height !== was.height && Date.now() - focusedAt < 1500), closed = was && !next; // later the person may have scrolled away on purpose
      was = next;
      set(next);
      if (opened) requestAnimationFrame(() => requestAnimationFrame(() => { if (field() === e) e?.scrollIntoView({ block: "nearest" }); })); // it may have been where the keyboard is now
      if (closed) window.scrollTo(0, 0); // Safari can leave the page pushed up
    };
    const measure = () => {
      clearTimeout(later); settled.forEach(clearTimeout);
      // A tap on a button takes the focus away before the button hears of it. If everything moved at once, the finger would miss.
      if (field()) put(); else later = setTimeout(() => put(), 180);
      settled = [setTimeout(() => put(), 400), setTimeout(() => put(true), 1000)]; // the last change of the size can come without an event
    };
    const focused = () => { focusedAt = Date.now(); measure(); };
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
