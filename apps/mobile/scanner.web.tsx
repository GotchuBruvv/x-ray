import React, { useEffect, useRef } from "react";

/** Safari asks for the camera only when a page wants it directly after a tap, so the scanner itself asks. */
export function useScanner() { return async () => globalThis.isSecureContext && !!navigator.mediaDevices?.getUserMedia; }

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
/** The camera in a browser. Reads the code with the browser's own reader where there is one, otherwise with a small one that comes with the app. */
export function Scanner({ onCode, onFail }: { onCode: (text: string) => void; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null), tell = useRef({ onCode, onFail });
  tell.current = { onCode, onFail };
  useEffect(() => {
    let over = false, stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      try {
        const reader = import("jsqr").then((m) => m.default);
        reader.catch(() => {});
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } });
        const v = video.current;
        if (over || !v) return stream.getTracks().forEach((t) => t.stop());
        v.srcObject = stream;
        await v.play();
        const Own = (globalThis as { BarcodeDetector?: { new (o: object): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
        const own = Own && (await Own.getSupportedFormats().catch(() => [] as string[])).includes("qr_code") ? new Own({ formats: ["qr_code"] }) : null;
        const canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { willReadFrequently: true });
        const look = async () => {
          if (over) return;
          if (v.videoWidth) try {
            let text = own ? (await own.detect(v))[0]?.rawValue : undefined;
            if (!own && pen) {
              const share = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
              canvas.width = Math.round(v.videoWidth * share); canvas.height = Math.round(v.videoHeight * share);
              pen.drawImage(v, 0, 0, canvas.width, canvas.height);
              text = (await reader)(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" })?.data;
            }
            if (text && !over) tell.current.onCode(text);
          } catch { /* the next picture */ }
          if (!over) timer = setTimeout(() => void look(), 180);
        };
        void look();
      } catch { stream?.getTracks().forEach((t) => t.stop()); if (!over) tell.current.onFail(); }
    })();
    return () => { over = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return <video ref={video} muted playsInline autoPlay aria-label="Camera" style={{ display: "block", width: "100%", height: 300, objectFit: "cover", background: "#000" }} />;
}
