export type ScreenRequest =
  | { t: "screen"; do: "start"; id: string }
  | { t: "screen"; do: "end" }
  | { t: "screen"; do: "display"; id: string; display: string }
  | { t: "screen"; do: "get"; id: string; path: string }
  | { t: "screen"; do: "post"; id: string; path: string; type: string; data: string }
  | { t: "screen"; do: "open" }
  | { t: "screen"; do: "text"; data: string }
  | { t: "screen"; do: "bytes"; data: string }
  | { t: "screen"; do: "close" };

export type ScreenReply =
  | { t: "screen"; is: "state"; state: "asking" | "starting" | "ready" | "ended" | "failed";
      code?: "not-allowed" | "declined" | "no-runtime" | "busy" | "host" | "closed";
      message?: string; displays?: { id: string; name: string }[]; display?: string | null }
  | { t: "screen"; is: "file"; id: string; status: number; type: string; part: number; last: boolean; data: string }
  | { t: "screen"; is: "open" }
  | { t: "screen"; is: "text"; data: string }
  | { t: "screen"; is: "bytes"; data: string }
  | { t: "screen"; is: "close"; code: number };

export type ScreenHandler = (
  device: { id: string; name: string; link: string },
  request: ScreenRequest,
  reply: (message: ScreenReply) => Promise<void>,
) => void;

function base64(data: unknown, limit: number) {
  if (typeof data !== "string" || data.length > Math.ceil(limit / 3) * 4) return false;
  try {
    const raw = atob(data);
    return raw.length <= limit && btoa(raw) === data;
  } catch { return false; }
}

export function parseScreen(value: unknown): ScreenRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const m = value as Record<string, unknown>;
  if (m.t !== "screen") return null;
  const exact = (...keys: string[]) => Object.keys(m).length === keys.length + 2 &&
    ["t", "do", ...keys].every(k => Object.prototype.hasOwnProperty.call(m, k)) ? value as ScreenRequest : null;
  switch (m.do) {
    case "end": case "open": case "close": return exact();
    case "text": return typeof m.data === "string" && new TextEncoder().encode(m.data).length <= 131072 ? exact("data") : null;
    case "bytes": return base64(m.data, 131072) ? exact("data") : null;
  }
  if (typeof m.id !== "string" || !/^[A-Za-z0-9_-]{21}[AQgw]$/.test(m.id)) return null;
  if (m.do === "start") return exact("id");
  if (m.do === "display") return typeof m.display === "string" && m.display.length > 0 && m.display.length <= 256 ? exact("id", "display") : null;
  if (typeof m.path !== "string" || /(\.\.|\/\/|[\\%:#])/.test(m.path) ||
    !/^(viewer|viewer-state|moonlight\/[A-Za-z0-9_./-]+(?:\?[A-Za-z0-9_./?&=+~-]{0,500})?)$/.test(m.path)) return null;
  if (m.do === "get") return exact("id", "path");
  if (m.do === "post" && typeof m.type === "string" && /^[ -~]{1,256}$/.test(m.type) && base64(m.data, 65536))
    return exact("id", "path", "type", "data");
  return null;
}
