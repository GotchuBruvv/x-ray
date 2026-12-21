import { useEffect, useRef } from "react";

interface Props {
  /** "vertical" bar resizes left/right widths; "horizontal" bar resizes top/bottom heights. */
  direction: "vertical" | "horizontal";
  label: string;
  value: number;
  min: number;
  max: number;
  /** Multiply drag delta by -1 when dragging left/up should increase the panel size. */
  invert?: boolean;
  /** Optional custom pixel-to-value mapper (for percentage splits). */
  toValue?: (startVal: number, deltaPx: number) => number;
  /** Keyboard step size in value units. */
  keyStep?: number;
  onChange: (next: number) => void;
  onDone?: (next: number) => void;
}

/** Accessible draggable splitter for resizing panels with pointer drag or arrow keys. */
export function ResizeHandle({ direction, label, value, min, max, invert = false, toValue, keyStep = 16, onChange, onDone }: Props) {
  const start = useRef<{ pos: number; val: number } | null>(null);
  const last = useRef(value);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));

  useEffect(() => () => {
    if (start.current) {
      start.current = null;
      delete document.body.dataset.resizing;
    }
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    start.current = { pos: direction === "vertical" ? e.clientX : e.clientY, val: value };
    last.current = value;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    document.body.dataset.resizing = direction;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const now = direction === "vertical" ? e.clientX : e.clientY;
    const delta = (now - start.current.pos) * (invert ? -1 : 1);
    const next = clamp(toValue ? toValue(start.current.val, delta) : start.current.val + delta);
    if (next !== last.current) {
      last.current = next;
      onChange(next);
    }
  };

  const finish = () => {
    if (!start.current) return;
    start.current = null;
    delete document.body.dataset.resizing;
    onDone?.(last.current);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? keyStep * 2.5 : keyStep;
    const dec = direction === "vertical" ? "ArrowLeft" : "ArrowUp";
    const inc = direction === "vertical" ? "ArrowRight" : "ArrowDown";
    if (e.key !== dec && e.key !== inc) return;
    e.preventDefault();
    e.stopPropagation();
    const rawDelta = (e.key === inc ? step : -step) * (invert ? -1 : 1);
    const next = clamp(value + rawDelta);
    onChange(next);
    onDone?.(next);
  };

  return (
    <div
      className={"resize-handle " + direction}
      role="separator"
      aria-orientation={direction}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title={`Drag or use arrow keys to resize ${label.toLowerCase()}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onKeyDown={onKeyDown}
    />
  );
}
