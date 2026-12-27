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
    let tall = { width: wide(), height: window.innerHeight }, closing = false, frame = 0;
    const finger = window.matchMedia("(pointer: coarse)").matches; // with a mouse there is no keyboard on the screen, and the window can be made lower while typing
    const page = () => {
      if (!finger) return window.innerHeight;
      const width = wide(), turned = width !== tall.width;
      // Turned round while the keyboard is open: the height without it is not known yet. A keyboard leaves less than 70% of the screen, the bars of a browser leave more.
      if (field()) { if (turned) tall = { width, height: was ? Math.max(window.innerHeight, 100 + 0.7 * (width > tall.width ? Math.min : Math.max)(screen.width, screen.height)) : window.innerHeight }; }
      else tall = { width, height: closing && !turned ? Math.max(tall.height, window.innerHeight) : window.innerHeight }; // while the keyboard closes the page can be short for a moment
      return Math.max(tall.height, window.innerHeight);
    };
    /** the field may be where the keyboard is now */
    const reveal = () => { const e = field(); cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { if (e && field() === e) e.scrollIntoView({ block: "nearest" }); }); }); };
    const put = () => {
      const width = tall.width, next = visibleWhile(!!field(), v, page());
      if (width !== tall.width) focusedAt = Date.now(); // turned round: the new height can come a little later than the new width
      if (next?.top === was?.top && next?.height === was?.height) return;
      const opened = next && (!was || next.height !== was.height && Date.now() - focusedAt < 1500), closed = was && !next; // later the person may have scrolled away on purpose
      was = next; if (next) closing = false;
      set(next);
      if (opened) reveal();
      if (closed) window.scrollTo(0, 0); // Safari can leave the page pushed up
    };
    const measure = () => {
      clearTimeout(later); settled.forEach(clearTimeout);
      // A tap on a button takes the focus away before the button hears of it. If everything moved at once, the finger would miss.
      if (field()) put(); else { page(); later = setTimeout(put, 180); }
      settled = [setTimeout(put, 400), setTimeout(() => { closing = false; put(); }, 1000)]; // the last change of the size can come without an event
    };
    const focused = () => { focusedAt = Date.now(); measure(); if (was) reveal(); }, left = () => { if (was) closing = true; cancelAnimationFrame(frame); measure(); };
    v.addEventListener("resize", measure);
    v.addEventListener("scroll", measure);
    document.addEventListener("focusin", focused);
    document.addEventListener("focusout", left);
    return () => {
      clearTimeout(later);
      settled.forEach(clearTimeout);
      cancelAnimationFrame(frame);
      v.removeEventListener("resize", measure);
      v.removeEventListener("scroll", measure);
      document.removeEventListener("focusin", focused);
      document.removeEventListener("focusout", left);
    };
  }, [web]);
  return now;
}

/** For a button beside a text box: a press leaves the keyboard open. */
export const keepsKeyboard = (web: boolean) => web ? { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() } as object : {};
