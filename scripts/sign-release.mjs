// Signs an installer so that X-RAY accepts it as an update. The private key stays outside the repository.
//   node scripts/sign-release.mjs key                      (makes the key once, prints the public half)
//   node scripts/sign-release.mjs <installer.exe> <version> (writes <installer.exe>.sig)
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const dir = join(homedir(), ".xray-release"), file = join(dir, "update-key.pem"), [what, version] = process.argv.slice(2);
const half = (k) => createPublicKey(k).export({ type: "spki", format: "der" }).toString("base64");
if (what === "key") {
  if (!existsSync(file)) { mkdirSync(dir, { recursive: true }); writeFileSync(file, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 }); }
  console.log(half(createPrivateKey(readFileSync(file))));
} else {
  if (!what || !version) { console.error("usage: sign-release.mjs <installer.exe> <version>"); process.exit(2); }
  const key = createPrivateKey(readFileSync(file)), text = Buffer.from(`x-ray update\n${version}\n${createHash("sha256").update(readFileSync(what)).digest("hex")}`);
  const sig = sign(null, text, key);
  if (!verify(null, text, createPublicKey(key), sig)) throw new Error("signature check failed");
  writeFileSync(`${what}.sig`, sig.toString("base64"));
  console.log("signed", what);
}
