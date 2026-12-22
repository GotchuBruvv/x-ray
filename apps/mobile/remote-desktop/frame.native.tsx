import React, { useMemo, useRef } from "react";
import { WebView } from "react-native-webview";
import { message, type FrameProps } from "./messages";

export function Frame({ html, token, output, receive }: FrameProps) {
  const ref = useRef<WebView>(null);
  const source = useMemo(() => ({ html, baseUrl: "https://viewer.invalid/" }), [html]);
  output.current = data => ref.current?.postMessage(JSON.stringify({ ...data, token }));
  return <WebView ref={ref} source={source} style={{ flex: 1, backgroundColor: "#050505" }}
    originWhitelist={["https://viewer.invalid", "about:blank"]}
    onShouldStartLoadWithRequest={({ url }) => url === source.baseUrl || url === "about:blank"}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false} onOpenWindow={() => {}}
    incognito scrollEnabled={false} mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback
    onError={() => receive({ kind: "error" })}
    onMessage={event => {
      const m = message(ref.current, ref.current, token, event.nativeEvent.data);
      if (m) receive(m);
    }} />;
}
