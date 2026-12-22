import React, { useLayoutEffect, useRef } from "react";
import { message, type FrameProps } from "./messages";

export function Frame({ html, token, output, receive }: FrameProps) {
  const ref = useRef<HTMLIFrameElement>(null), given = useRef(false);
  useLayoutEffect(() => {
    output.current = data => ref.current?.contentWindow?.postMessage(JSON.stringify({ ...data, token }), "*");
    const listener = (e: MessageEvent) => {
      const data = message(e.source, ref.current?.contentWindow, token, e.data);
      if (data) receive(data);
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [token, output, receive]);
  return <iframe title="Desktop" ref={ref} sandbox="allow-scripts allow-pointer-lock"
    style={{ border: 0, width: "100%", height: "100%", background: "#050505" }} src="/phone/viewer.html"
    onLoad={() => { if (given.current) return; given.current = true; ref.current?.contentWindow?.postMessage({ viewer: html }, "*"); }} />;
}
