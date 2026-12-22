import { base64, type Bridge } from "./bridge";

export function message(source: unknown, frame: unknown, token: string, raw: unknown) {
  if (!frame || frame !== source || typeof raw !== "string" || raw.length > 850000) return;
  try {
    const m = JSON.parse(raw);
    if (m?.token === token) return m;
  } catch { /* unrelated window message */ }
}

export type FrameProps = {
  html: string;
  token: string;
  receive: (data: ReturnType<typeof message>) => void;
  output: { current: (message: object) => void };
};

export async function respond(bridge: Bridge, m: ReturnType<typeof message>, send: (data: object) => void) {
  if (m.kind === "file" && Number.isSafeInteger(m.id)) {
    try {
      const file = m.method === "POST" ? await bridge.post(m.path, m.type, m.data) : await bridge.get(m.path);
      send({ is: "file", id: m.id, status: file.status, type: file.type, data: base64(file.bytes) });
    } catch { send({ is: "file", id: m.id, status: 0 }); }
  } else if (["open", "text", "bytes", "close"].includes(m.kind)) bridge.signal(m.kind, m.data);
}
