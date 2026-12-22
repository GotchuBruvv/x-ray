import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type * as Ws from "ws";
import type { ScreenHandler, ScreenReply, ScreenRequest } from "../../../../packages/remote/src/screen";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { RemoteControlPolicyStore } from "../remote-control-policy-store";
import type { RemoteScreenGateway } from "../remote-screen-gateway";

const requireModule = createRequire(import.meta.url);
const sockets: typeof Ws = requireModule(join(dirname(requireModule.resolve("ws/package.json")), "index.js"));
type State = Extract<ScreenReply, { is: "state" }>;
type FileRequest = Extract<ScreenRequest, { do: "get" | "post" }>;
type Phone = Parameters<ScreenHandler>[0];

export type PhoneScreen = ReturnType<typeof createPhoneScreen>;

export function createPhoneScreen(gateway: RemoteScreenGateway, policy?: RemoteControlPolicyStore) {
  let active: ReturnType<typeof connect> | undefined;
  let closing = Promise.resolve();
  const status = () => ({
    ready: gateway.capabilities().ready,
    ask: policy?.get().askOnHost ?? true,
    phone: active?.phone.name ?? null,
  });

  function connect(phone: Phone, reply: Parameters<ScreenHandler>[2]) {
    const controller = new AbortController();
    const { signal } = controller;
    const memberId = "xray-phone:" + phone.id;
    let sessionId = "", base = "", cookie = "";
    let socket: Ws.WebSocket | undefined;
    let starting: Promise<void>;
    const send = (msg: ScreenReply) => signal.aborted ? Promise.resolve() : reply(msg);
    const ready = () => {
      const caps = gateway.capabilities();
      return send({ t: "screen", is: "state", state: "ready",
        displays: caps.displays.map(d => ({ id: d.id, name: d.label })), display: caps.selectedDisplayId });
    };

    async function finish(code?: State["code"]) {
      if (signal.aborted) return;
      controller.abort();
      socket?.terminate();
      cookie = "";
      active = undefined;
      void reply(code ? { t: "screen", is: "state", state: "failed", code }
        : { t: "screen", is: "state", state: "ended" });
      if (sessionId) await runCauseEffect(gateway.closeSession(sessionId));
    }

    async function start() {
      if (status().ask) void send({ t: "screen", is: "state", state: "asking" });
      const session = await runCauseEffect(gateway.createLoopbackSession({
        memberId, teamSessionId: phone.link, signal,
        starting: () => void send({ t: "screen", is: "state", state: "starting" }),
        closed: () => void finish(),
      }));
      sessionId = session.id;
      if (signal.aborted) return runCauseEffect(gateway.closeSession(sessionId));
      const url = new URL(".", session.viewerUrl);
      if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port) throw Error("Invalid listener");
      base = url.href;
      const response = await fetch(base + "authorize", {
        method: "POST", redirect: "error", signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant: session.viewerGrant }),
      });
      if (signal.aborted) return;
      cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
      if (!response.ok || !cookie) throw Error("Viewer unavailable");
      await ready();
    }

    async function file(request: FileRequest) {
      const { id, path } = request;
      let part = 0;
      try {
        // The core validated the relative path. Never resolve a phone-supplied origin or follow redirects.
        const target = new URL(base + path);
        if (!target.href.startsWith(base) || !/^(viewer|viewer-state|moonlight\/.*)$/.test(target.pathname.slice(new URL(base).pathname.length)))
          throw Error("Invalid viewer file");
        const response = await fetch(target, {
          signal, redirect: "manual",
          ...(request.do === "post"
            ? { method: "POST", body: Buffer.from(request.data, "base64"), headers: { Cookie: cookie, "Content-Type": request.type } }
            : { headers: { Cookie: cookie } }),
        });
        const type = response.headers.get("content-type") ?? "application/octet-stream";
        const chunk = (data: Buffer, last: boolean) => send({ t: "screen", is: "file", id,
          status: response.status, type, part: part++, last, data: data.toString("base64") });
        let pending = Buffer.alloc(0);
        if (response.body) for await (const bytes of response.body) {
          pending = Buffer.concat([pending, bytes]);
          while (pending.length > 98304) {
            await chunk(pending.subarray(0, 98304), false);
            pending = pending.subarray(98304);
          }
        }
        await chunk(pending, true);
      } catch {
        await send({ t: "screen", is: "file", id, status: 502, type: "text/plain", part, last: true, data: "" });
      }
    }

    function open() {
      if (socket) return;
      const ws = socket = new sockets.WebSocket(base.replace(/^http:/, "ws:") + "stream", {
        headers: { Cookie: cookie }, maxPayload: 131072, perMessageDeflate: false,
      });
      ws.on("open", () => void send({ t: "screen", is: "open" }));
      ws.on("message", (raw, binary) => {
        ws.pause();
        const data = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        void send(binary ? { t: "screen", is: "bytes", data: data.toString("base64") }
          : { t: "screen", is: "text", data: data.toString() }).then(() => ws.resume());
      });
      ws.on("error", () => ws.terminate());
      ws.on("close", (code) => {
        socket = undefined;
        void send({ t: "screen", is: "close", code });
      });
    }

    return {
      phone, memberId,
      begin() {
        starting = start().catch(error => {
          const status = error?.status;
          return finish(status === 403 ? "declined" : status === 429 || status === 409 ? "busy" : "host");
        });
      },
      stop() {
        closing = Promise.allSettled([closing, finish(), starting]).then(() => {});
        return closing;
      },
      request(m: ScreenRequest) {
        if (!cookie) {
          if (m.do === "get" || m.do === "post") void send({ t: "screen", is: "file", id: m.id, status: 503, type: "text/plain", part: 0, last: true, data: "" });
          return;
        }
        switch (m.do) {
          case "display":
            void runCauseEffect(gateway.selectDisplay(m.display)).then(ready, () => finish("host"));
            break;
          case "get": case "post": void file(m); break;
          case "open": open(); break;
          case "close": socket?.close(); break;
          case "text": case "bytes":
            if (socket?.readyState !== sockets.WebSocket.OPEN) return void finish("closed");
            socket.send(m.do === "bytes" ? Buffer.from(m.data, "base64") : m.data);
        }
      },
    };
  }

  const handle: ScreenHandler = (phone, request, reply) => {
    if (request.do === "start") {
      if (active || !status().ready)
        return void reply({ t: "screen", is: "state", state: "failed", code: active ? "busy" : "no-runtime" });
      active = connect(phone, reply);
      active.begin();
    } else if (active?.phone.link === phone.link) {
      if (request.do === "end") void active.stop();
      else active.request(request);
    } else if (request.do !== "end") void reply({ t: "screen", is: "state", state: "failed", code: "closed" });
  };

  return {
    handle, status,
    name: (memberId: string) => active?.memberId === memberId ? active.phone.name : undefined,
    async control(action?: boolean | "stop") {
      if (action === "stop") await (active?.stop() ?? closing);
      else if (typeof action === "boolean" && policy)
        await runCauseEffect(policy.set({ ...policy.get(), askOnHost: action }));
      return status();
    },
  };
}
