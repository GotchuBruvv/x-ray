# X-RAY remote link v1

## Desktop integration

The Electron main process owns the keys, trust file, sharing policy and approval dialog. This package does not start a listener on import or construction. Call start only after the user enables Remote. Bind the selected LAN interface and use a stable port for reconnection. With the default wildcard bind, pass a reachable private IPv4 advertiseHost. The firewall must limit inbound traffic to the intended LAN.

```ts
import { RemoteServer, JsonTrustedDeviceStore } from "@xray/remote"

// Generate once with keyPair() and protect the secret in OS-backed storage.
// Load the same keys and private trust directory on subsequent launches.
const store = new JsonTrustedDeviceStore(trustPath)
const link = new RemoteServer({
  keys, store, host: lanIPv4, port: 43127, device: "X-RAY Desktop",
  snapshot: query => sharedEventsFor(query)
})
link.on("pairRequest", async ({ id, deviceName, fingerprint }) => {
  try {
    const matched = await askUserToCompare(deviceName, fingerprint)
    if (matched) link.approve(id)
    else link.reject(id)
  } catch {
    link.reject(id)
  }
})
await link.start()
const { qrPayload } = link.createPairingOffer()
showLocallyAsQR(qrPayload)
```

The example assumes host-provided UI and data functions. Render the device name as untrusted text. Never log the QR, secret keys or events. Use link.broadcast(batch), link.setStatus({ collectors, capture, samples }) and link.notify({ level, title, body }) for updates. Send only explicitly shared, redacted fields, including in notifications, status, identifiers and paths. Use store.list() to populate device management, link.revoke(pk) to forget a phone and terminate its sockets, and await link.stop() when disabled. The default MemoryTrustedDeviceStore lasts for one server instance. JsonTrustedDeviceStore replaces a JSON array via an exclusive temporary file with mode 0600. Use one writer and a private parent directory with restrictive ACLs on Windows.

## Phone control

Each paired phone starts with view access only. Older trust files work the same way. Only the computer can save `control: true`. Under Phone, check **May control builds** and choose **Allow** for that phone.

Anyone holding a stolen, still unlocked phone with control can pause, resume, stop or hand over a running build shown on it. Stopping interrupts workers and leaves file changes in place. A handover shares project context with another agent and keeps the build's existing permissions. A phone can only hand over to the helpers chosen for that build. It cannot start a new build, type, answer questions or grant permissions.

Uncheck **May control builds** to block further actions immediately, even while connected. Choose **Revoke** to disconnect a lost phone and remove its access. Neither step undoes work already done.

After hello and on permission changes the desktop sends `control` with boolean `allowed`. The phone sends `act` with a fresh 16-byte base64url `id`, a displayed `build` ID and `what` (pause, resume, stop or handover). Only handover takes an `agent` (claude-code, codex, antigravity or opencode). The desktop ignores recent duplicate IDs and limits each phone to one action per second and ten per minute. It replies with `acted`, the same `id`, boolean `ok` and a short `message`.

## Bots and files

`bots: true` is a third permission, saved apart from control and start, and also off for older trust files. With it the phone sends `ask` with a fresh `id` and one question from a fixed list ([ask.ts](../packages/remote/src/ask.ts)). Every field is checked, and anything else ends the connection. The desktop answers with `answer` and the same `id`. While a chat is open it sends `chat` with only what changed, at most about twice a second. The permission is read again before each answer and each change. A phone may ask 40 questions in ten seconds. Errors that contain a path are replaced by a general sentence.

Anyone holding a stolen, still unlocked phone with this permission can use your bots with everything the bots may do on your computer. Revoke a lost phone at once.

## Wire format

Transport is text JSON on ws://host:port/xray. Binary values use unpadded base64url. The desktop and phone each own an X25519 TweetNaCl box keypair. The QR is xray://pair?h=HOST&p=PORT&k=DESKTOP_PUBLIC&c=CODE&e=EXPIRY. CODE is 16 random bytes and EXPIRY is Unix milliseconds, 120 seconds from issue. Issuing a new offer replaces the unused offer.

1. The desktop sends a fresh 16-byte challenge as {challenge}. The phone sends {t, pk, proof} with its public key and t equal to pair or resume. The proof is a box containing {t, client, deviceName, mac}. The client token is 16 fresh random bytes. Pairing includes HMAC-SHA256 keyed by the decoded code over the raw phone public key. Resume omits mac and requires existing trust. Device names use 1–48 ASCII letters, digits, spaces, dots, underscores or hyphens.
2. The server consumes the valid code before emitting pairRequest. No data flows until explicit approval before expiry. Both displays use the first unsigned big-endian 32 bits of SHA-256(desktop public bytes || phone public bytes) modulo one million, padded to six digits. Reject a mismatch. Rejection, timeout or disconnect requires a fresh offer.
3. Each box is {nonce, box} with a fresh 24-byte random nonce and nacl.box ciphertext over UTF-8 JSON [challenge, senderPublic, recipientPublic, counter, message]. Each direction starts at 1, including the phone proof and desktop hello. Require the next exact counter. The phone checks its client token echoed in hello and pins the QR desktop key. This binds traffic to the socket and direction even when long-term keys are reused.
4. All subsequent application traffic is boxed. WebSocket protocol ping/pong operates separately every 20 seconds. Invalid authentication, sequence errors or disallowed requests disconnect the peer. The server logs a generic rejection without payloads.

| Direction | Messages |
| --- | --- |
| Phone | subscribe enables live events. ping is a no-op. snapshot_request accepts live true (default) or an opaque captureId of 1–128 alphanumerics, underscores or hyphens. replay_request uses inclusive from and to in Unix milliseconds. |
| Desktop | hello carries device, version 1 and client. snapshot carries events, replay and more. Collect pages until more is false. events carries batch. status carries collectors, capture and samples with optional cpu_pct and working_set in bytes. notification carries level, title and body. |

A synchronous snapshot callback must select only authorized captures by ID. Never turn IDs into filesystem paths. Without a callback the server uses the last 5,000 accepted live events and returns an empty result for named captures. Replay filters by occurred_at. Return events in chronological order within the requested interval. The server takes at most the last 5,000 inputs, skips unredacted, retained-content, invalid or oversized events and reapplies schema redaction. Live batches may interleave with snapshot pages. Merge by source_event_id.

Limits include five trusted devices, five sockets including pending requests, a ten-second handshake, 256 KiB frames, 24 incoming messages per second per socket and one snapshot or replay at a time at least 500 ms apart. Live batches flush at most four times a second. The live queue retains the latest 5,000 under overload. Slow consumers can be disconnected.

## Threat model

Assume trusted endpoints and a private pairing display. The link aims to protect event content and authenticity against LAN observers and active intermediaries. IPs, public phone keys, message sizes and timing remain visible. A copied code permits an approval attempt and can consume the offer. Compare both displays in person. A fingerprint alone is insufficient authorization.

There is no relay, command channel, file browser or remote write API. Every trusted phone sees the same published stream. A compromised phone can copy what it receives. Revocation prevents future access and cannot erase prior copies. Static keys provide no forward secrecy. Rotate compromised keys, clear trust and pair again. Availability attacks, malicious desktop data, compromised OS storage, clipboard leakage and network isolation are outside this protocol's guarantees. Do not expose the listener to the internet or forward its port.

## Remote desktop

On the computer, open Phone and turn on May use remote desktop for the paired phone. Open Desktop on the phone and choose Share screen on the computer. The preview is view only. Turning off the permission ends sharing.
