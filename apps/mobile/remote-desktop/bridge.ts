import { decode, encode, token, type ScreenRequest, type ScreenReply } from "@xray/remote/protocol";

export type State = Extract<ScreenReply, { is: "state" }>;
export type Signal = Exclude<ScreenReply, { is: "file" | "state" }>;
export type FileReply = { status: number; type: string; bytes: Uint8Array };
type Job = {
  request: Extract<ScreenRequest, { do: "get" | "post" }>;
  chunks: Uint8Array[];
  size: number;
  status?: number;
  type?: string;
  timer: ReturnType<typeof setTimeout>;
  done: (file: FileReply) => void;
  fail: (error: Error) => void;
};

export function base64(bytes: Uint8Array) {
  return encode(bytes).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(bytes.length / 3) * 4, "=");
}

function unpack(data: string, limit: number) {
  if (typeof data !== "string" || data.length > 4 * Math.ceil(limit / 3)) throw Error("Too large");
  const bytes = data ? decode(data.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")) : new Uint8Array();
  if (bytes.length > limit || base64(bytes) !== data) throw Error("Invalid data");
  return bytes;
}

export function validPath(path: string) {
  return typeof path === "string" && /^(?:viewer(?:-state)?|moonlight\/[\w./-]+(?:\?[\w./&=+~-]{0,500})?)$/.test(path)
    && !path.includes("..") && !path.includes("//");
}

function validSignal(kind: string, data: string) {
  try {
    return typeof data === "string" && (kind === "bytes" ? !!unpack(data, 131072)
      : data.length <= 131072 && new TextEncoder().encode(data).length <= 131072);
  } catch { return false; }
}

// One instance per session. Never reuse a receiver after disposal.
export class Bridge {
  private jobs = new Map<string, Job>();
  private queue: Job[] = [];
  private total = 0;
  private disposed = false;
  private socket: "closed" | "opening" | "open" | "closing" = "closed";
  onSignal: (reply: Signal) => void = () => {};
  onState: (reply: State) => void = () => {};
  constructor(private send: (request: ScreenRequest) => void) {}

  get(path: string) { return this.request(path); }
  post(path: string, type: string, data: string) { return this.request(path, { type, data }); }

  private async request(path: string, body?: { type: string; data: string }) {
    if (this.disposed || !validPath(path) || this.queue.length >= 256) throw Error("Invalid request");
    if (body) {
      if (typeof body.type !== "string" || /[\r\n]/.test(body.type) || body.type.length > 256) throw Error("Invalid type");
      unpack(body.data, 65536);
    }
    const id = token();
    return new Promise<FileReply>((done, fail) => {
      const timer = setTimeout(() => {
        this.queue = this.queue.filter(job => job.request.id !== id);
        const job = this.jobs.get(id);
        fail(Error("Viewer timed out"));
        if (job) this.finish(job); else this.pump();
      }, 60000);
      this.queue.push({ request: body ? { t: "screen", do: "post", id, path, ...body }
        : { t: "screen", do: "get", id, path }, timer, done, fail, chunks: [], size: 0 });
      this.pump();
    });
  }

  private pump() {
    while (this.queue.length && this.jobs.size < 6) {
      const job = this.queue.shift()!;
      this.jobs.set(job.request.id, job);
      try { this.send(job.request); }
      catch { this.finish(job); }
    }
  }

  private finish(job: Job, file?: FileReply) {
    clearTimeout(job.timer);
    this.jobs.delete(job.request.id);
    this.total = Math.max(0, this.total - job.size); // only what is on its way counts
    if (file) job.done(file);
    else job.fail(Error("Viewer file unavailable"));
    this.pump();
  }

  signal(kind: "open" | "close" | "text" | "bytes", data = ""): void {
    if (this.disposed) return;
    if (kind === "open" && this.socket === "closed") {
      this.socket = "opening";
      this.send({ t: "screen", do: "open" });
    } else if (kind === "close" && (this.socket === "opening" || this.socket === "open")) {
      this.socket = "closing";
      this.send({ t: "screen", do: "close" });
    } else if ((kind === "text" || kind === "bytes") && this.socket === "open") {
      if (!validSignal(kind, data)) return this.signal("close");
      this.send({ t: "screen", do: kind, data });
    }
  }

  receive(reply: ScreenReply) {
    if (this.disposed) return;
    if (reply.is === "state") return this.onState(reply);
    if (reply.is !== "file") {
      if (this.socket === "closed") return;
      if (reply.is === "close") this.socket = "closed";
      else if (reply.is === "open" && this.socket === "opening") this.socket = "open";
      else if (reply.is === "bytes" || reply.is === "text") {
        if (this.socket !== "open") return;
        if (!validSignal(reply.is, reply.data)) return this.signal("close");
      } else return;
      return this.onSignal(reply);
    }
    const job = this.jobs.get(reply.id);
    if (!job) return;
    try {
      const { part, status, type, last } = reply;
      if (part !== job.chunks.length || typeof last !== "boolean" || !Number.isInteger(status)
        || status < 100 || status > 599 || typeof type !== "string" || type.length > 256
        || (part && (status !== job.status || type !== job.type))) throw Error();
      const chunk = unpack(reply.data, 96 * 1024);
      if (!chunk.length && !last) throw Error();
      this.total += chunk.length;
      job.size += chunk.length;
      if (job.size > 4194304 || this.total > 12582912) throw Error();
      job.status = status;
      job.type = type;
      job.chunks.push(chunk);
      if (!last) return;
      const bytes = new Uint8Array(job.size);
      let offset = 0;
      for (const piece of job.chunks) { bytes.set(piece, offset); offset += piece.length; }
      this.finish(job, { status, type, bytes });
    } catch { this.finish(job); }
  }

  dispose() {
    this.disposed = true;
    const jobs = [...this.jobs.values(), ...this.queue];
    this.queue = [];
    for (const job of jobs) this.finish(job);
  }
}
