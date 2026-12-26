import React, { useEffect, useMemo, useRef } from "react";
import { View } from "react-native";
import { WebView, type WebViewProps } from "react-native-webview";
import { token } from "@xray/remote/protocol";
import type { VoiceProps } from "./voice";

/** The app records in a page of its own without a network: the same steps as voice.ts, in plain JavaScript. */
export const canRecord = () => true;
/** the types of the package do not fit this version of React */
const Page = WebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebView> }>;
const NO_MIC = "Your phone did not give the microphone to X-RAY. Allow it in the settings of your phone, or use the microphone of your keyboard.";
const page = (key: string) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'"><script>
const say = (m) => window.ReactNativeWebView.postMessage(JSON.stringify({ key: "${key}", ...m }));
let over = false, stream, context, room = NaN, loud = 0, quiet = 0, all = 0; const blocks = [];
function shut() { over = true; if (stream) stream.getTracks().forEach((t) => t.stop()); if (context) context.close().catch(() => {}); }
function send() {
  if (over) return; shut();
  let text = "";
  for (const b of blocks) { const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) { const x = Math.max(-1, Math.min(1, b[i])); out[i] = Math.round((Math.sign(x) * Math.log1p(255 * Math.abs(x)) / Math.log(256) + 1) * 127.5); } text += String.fromCharCode.apply(null, out); }
  say({ is: "done", data: loud > 0.1 ? btoa(text) : "" });
}
const listen = (e) => { try { const m = JSON.parse(e.data); if (m.key === "${key}" && m.finish) send(); } catch {} };
window.addEventListener("message", listen); document.addEventListener("message", listen);
(async () => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }))().then(async (s) => {
  stream = s; if (over) return shut(); setTimeout(() => { if (!over && !all) { shut(); say({ is: "fail" }); } }, 5000); setTimeout(send, 65000);
  context = new AudioContext({ sampleRate: 16000 }); await context.resume();
  const tap = context.createScriptProcessor(2048, 1, 1); let told = 0;
  tap.onaudioprocess = (e) => {
    if (over) return;
    const block = new Float32Array(e.inputBuffer.getChannelData(0)), sec = block.length / 16000; let sum = 0;
    for (const x of block) sum += x * x;
    const db = 20 * Math.log10(Math.max(Math.sqrt(sum / block.length), 1e-5));
    if (db > -95) room = Number.isNaN(room) ? Math.min(db, -45) : Math.min(db, room + sec * 2);
    blocks.push(block); all += sec;
    if (db - room > 9 && db > -62) { loud += sec; quiet = 0; } else quiet += sec;
    if (all - told > 0.2) { told = all; say({ is: "level", n: Math.min(1, Math.max(0, (db - room - 6) / 24)) }); }
    if (loud > 0.25 && quiet > 1.3 || all > 55 || loud < 0.1 && all > 12) send();
  };
  context.createMediaStreamSource(s).connect(tap); tap.connect(context.destination);
}).catch(() => { shut(); say({ is: "fail" }); });
say({ is: "ready" });
</script>`;

export function Voice({ finish, level, done, fail }: VoiceProps) {
  const ref = useRef<WebView>(null), key = useMemo(() => token(), []);
  const source = useMemo(() => ({ html: page(key), baseUrl: "https://voice.invalid/" }), [key]);
  // a press before the page is ready is kept, and nothing can hold the microphone for longer than a minute
  const ready = useRef(false), early = useRef(false), end = () => ref.current?.postMessage(JSON.stringify({ key, finish: true }));
  finish.current = () => { if (ready.current) end(); else early.current = true; };
  useEffect(() => { const timer = setTimeout(() => fail(NO_MIC), 90_000); return () => clearTimeout(timer); }, []);
  return <View style={{ width: 1, height: 1, opacity: 0, position: "absolute" }} pointerEvents="none">
    <Page ref={ref} source={source} originWhitelist={["https://voice.invalid", "about:blank"]} incognito
      onShouldStartLoadWithRequest={({ url }) => url === source.baseUrl || url === "about:blank"}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false} mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false}
      mediaCapturePermissionGrantType="grant" mediaPlaybackRequiresUserAction={false} onError={() => fail(NO_MIC)}
      onMessage={(event) => {
        try {
          const m = JSON.parse(event.nativeEvent.data);
          if (m.key !== key) return;
          if (m.is === "ready") { ready.current = true; if (early.current) end(); } else if (m.is === "level") level(Number(m.n) || 0); else if (m.is === "done") done(String(m.data)); else if (m.is === "fail") fail(NO_MIC);
        } catch { /* not from this page */ }
      }} />
  </View>;
}
