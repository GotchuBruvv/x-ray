import { fromMuLaw, SOUND } from "@xray/remote";

/** What was said on a phone: it comes in parts, and the speech recognition of this computer writes it down. */
export type Hear = (wav: Uint8Array) => Promise<{ text: string; also?: string; stop?: boolean }>;
const HEAR_MS = 60_000;

export function wav(samples: Float32Array): Uint8Array {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SOUND.rate, 24); out.writeUInt32LE(SOUND.rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((x, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  return new Uint8Array(out);
}

export function phoneSounds(hear: Hear | undefined) {
  /** one unfinished recording for each phone */
  const sounds = new Map<string, { id: string; next: number; parts: Buffer[]; timer: NodeJS.Timeout }>();
  const drop = (who: string) => { clearTimeout(sounds.get(who)?.timer); sounds.delete(who); };
  /** null until the last part is here */
  const take = async (part: { sound: string; part: number; last: boolean; data: string }, from: string) => {
    if (!hear) throw new Error("Speech is not part of this version.");
    // A recording that is never finished does not stay here.
    if (part.part === 0) { drop(from); sounds.set(from, { id: part.sound, next: 0, parts: [], timer: setTimeout(() => sounds.delete(from), 60_000).unref() }); }
    const sound = sounds.get(from);
    if (!sound || sound.id !== part.sound || sound.next !== part.part) { drop(from); throw new Error("The recording did not arrive whole. Please say it again."); }
    sound.next++; sound.parts.push(Buffer.from(part.data, "base64"));
    if (!part.last) return null;
    const all = Buffer.concat(sound.parts); drop(from);
    if (all.length < SOUND.rate / 5) throw new Error("That was too short. Hold on until you have said it.");
    // The phone waits a little longer than this, so what it was told has failed is never carried out later.
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error("Writing down what you said took too long. Please say it again.")), HEAR_MS); });
    const heard = await Promise.race([hear(wav(fromMuLaw(all))), late]).finally(() => clearTimeout(timer));
    if (!/[\p{L}\p{N}]/u.test(heard.text)) throw new Error("Nothing was understood. Please say it again.");
    return heard;
  };
  return Object.assign(take, { /** the phone is gone */ drop });
}
