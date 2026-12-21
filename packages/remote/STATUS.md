# Remote verification

Passed from the repository root on Windows with Node 26.8.1

- npx tsc --noEmit
- npx vitest run — 34 tests passed in two files, including 14 remote tests.

Remote coverage includes localhost approval and matching fingerprint, subscribe, empty live snapshot, event filtering and delivery, notification, status, trusted resume, expiry, wrong proof, rejection, code reuse, revocation and blocked resume, ciphertext tampering, duplicate and skipped counters, cross-session rejection, disallowed commands, plaintext rejection, JSON store reload and revocation, multi-page replay bounds and incoming rate limiting.

The POSIX mode assertion is skipped on Windows. No Electron UI, real LAN, hardware, firewall, heartbeat timing, five-device capacity, full 5,000-event load, security audit or native mobile tests were run.
