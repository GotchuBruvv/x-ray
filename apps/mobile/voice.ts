import { useEffect } from "react";
import { muLaw } from "@xray/remote/protocol";

/** Records until the person stops speaking or presses the button again. In a browser it does so itself; voice.native.tsx is for the app. */
export type VoiceProps = { /** set to the way to end it now */ finish: { current: () => void }; level: (n: number) => void; done: (base64: string) => void; fail: (why: string) => void };
/** A browser gives the microphone only to pages that came over https. */
export const canRecord = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
export const NO_MIC = "Your phone did not give the microphone to X-RAY. Allow it in the settings of your phone, or use the microphone of your keyboard.";

export function Voice({ finish, level, done, fail }: VoiceProps) {
  useEffect(() => {
    let over = false, stream: MediaStream | undefined, context: AudioContext | undefined;
    const blocks: Float32Array[] = []; let room = NaN, loud = 0, quiet = 0, all = 0;
    const watch: ReturnType<typeof setTimeout>[] = [];
    const shut = () => { over = true; watch.forEach(clearTimeout); stream?.getTracks().forEach((t) => t.stop()); void context?.close().catch(() => {}); };
    const send = () => {
      if (over) return; shut();
      const whole = new Float32Array(blocks.reduce((n, b) => n + b.length, 0)); let at = 0;
      for (const b of blocks) { whole.set(b, at); at += b.length; }
      const bytes = muLaw(whole); let text = "";
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      done(loud > 0.1 ? btoa(text) : "");
    };
    finish.current = send;
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(async (s) => {
      stream = s; if (over) return shut();
      // no sound comes, or it stops coming: the microphone is never left open
      watch.push(setTimeout(() => { if (!over && !all) { shut(); fail(NO_MIC); } }, 5000), setTimeout(send, 65_000));
      context = new AudioContext({ sampleRate: 16000 }); await context.resume();
      const tap = context.createScriptProcessor(2048, 1, 1);
      tap.onaudioprocess = (e) => {
        if (over) return;
        const block = new Float32Array(e.inputBuffer.getChannelData(0)), s = block.length / 16000; let sum = 0;
        for (const x of block) sum += x * x;
        const db = 20 * Math.log10(Math.max(Math.sqrt(sum / block.length), 1e-5));
        if (db > -95) room = Number.isNaN(room) ? Math.min(db, -45) : Math.min(db, room + s * 2);
        const voice = db - room > 9 && db > -62;
        blocks.push(block); all += s;
        if (voice) { loud += s; quiet = 0; } else quiet += s;
        level(Math.min(1, Math.max(0, (db - room - 6) / 24)));
        if (loud > 0.25 && quiet > 1.3 || all > 55 || loud < 0.1 && all > 12) send();
      };
      context.createMediaStreamSource(s).connect(tap); tap.connect(context.destination);
    }).catch(() => { if (!over) { shut(); fail(NO_MIC); } });
    return shut;
  }, []);
  return null;
}
