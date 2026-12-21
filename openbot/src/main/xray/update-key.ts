import { createHash, createPublicKey, verify } from "node:crypto";

/** Public half of the key that signs X-RAY's installers (scripts/sign-release.mjs). The private half is never in the repository. */
const KEY = "MCowBQYDK2VwAyEAYIjljgFXp2Av8yvVq3CsathiIWxW+u7ATjjEcmC/FcQ=";

/** An update counts only when it was signed for exactly this version, whatever GitHub itself says about the file. */
export function isOurs(installer: Buffer, version: string, signature: string, key = KEY): boolean {
  try {
    const text = Buffer.from(`x-ray update\n${version}\n${createHash("sha256").update(installer).digest("hex")}`);
    return verify(null, text, createPublicKey({ key: Buffer.from(key, "base64"), type: "spki", format: "der" }), Buffer.from(signature.trim(), "base64"));
  } catch { return false; }
}
