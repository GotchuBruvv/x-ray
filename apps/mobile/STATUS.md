# Mobile verification

Passed in apps/mobile on Windows with Node 26.8.1 and Expo SDK 58

- npx tsc --noEmit
- npx expo install --check (online with the cache redirected into the workspace after a profile permission error)
- npx expo export --platform web
- npx expo export --platform android --no-bytecode --output-dir dist/android-preview (JavaScript bundle only)

Metro warned about falling back to file resolution for @noble/hashes/crypto.js on web. The export completed. The first export attempt failed on a JSON byte-order mark, which was removed.

No native builds, iOS export, expo-doctor, browser interaction, physical device, camera, SecureStore runtime, LAN or desktop UI tests were run. The shared client was tested over localhost in Node.
