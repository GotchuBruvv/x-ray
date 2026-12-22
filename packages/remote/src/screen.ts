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
