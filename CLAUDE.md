# Sotto (working name): project rules

End-to-end encrypted messenger. Expo app, Fastify server, libsignal. License: AGPL-3.0-only.
Read `docs/PLAN.md` and `docs/THREAT_MODEL.md` before changing anything that touches keys, messages or media.

## Commands
- `npm run up` / `npm run down`: local server, database, storage and mail catcher (codes at http://localhost:58025)
- `npm run typecheck`, `npm test`: all workspaces. Server tests need `npm run up` first.
- Android: `cd apps/mobile && npx expo prebuild -p android --clean`, then in `android/`:
  - `./gradlew :secure-core:connectedDebugAndroidTest -PreactNativeArchitectures=arm64-v8a` (needs an emulator)
  - `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a`
- Set `JAVA_HOME` to JDK 17 and `ANDROID_HOME` to the SDK. `android/` is generated: change `app.config.ts` or `plugins/` instead.
- `npm run build:android:local` then `npm run e2e`: the real app on emulators `emulator-5570` and `emulator-5572` against the local server. This build allows http and is debug-signed: never distribute it.
- Device scripts run in order and share the signed-in phones: `e2e`, `e2e-media`, `e2e-relogin`, `e2e-ui`, `e2e-account`. Keep the Mac awake (`caffeinate -i`).
- `scripts/look.ts`, then `look2.ts`: pictures of the screens in `artifacts/`. `look3.ts`, then `look4.ts`: gestures. `look5.ts <username on 5570>`, then `look6.ts`: GIFs, hold menu, nicknames, backgrounds. `smooth.ts <username on 5570> <username on 5572>`: scrolling speed in a long chat. To judge smoothness, turn animations on (`new Device(serial, name, true)`; the other scripts turn them off), record with `screenrecord`, and look at each frame with `scripts/art/filmstrip.swift <film.mp4> <out.png>`. The screen can't be read while recording or playing sound, so tap by position (`Device.voice`).
- `scripts/e2e-call.ts <username on 5570> [contact on 5572]`: real voice and video calls through the local relay (coturn). A running call can't be read (its clock ticks), so the script taps by position and reads the chat afterwards.
- `scripts/e2e-call2.ts <name shown on 5570> <name shown on 5572>`: calls in awkward moments (open menu, recording, network change). Run it after `e2e-call.ts`.
- `scripts/phone.sh`: test on a real phone over Wi-Fi. It opens the server and storage ports to the network; `npm run up` closes them. It also leaves an APK that points to the Wi-Fi address, so rebuild before `npm run e2e`.
- `scripts/demo.ts <photo.jpg>`: the README pictures, with invented people. Use a separate empty server and save emulator snapshots first. `docs/images/source/banner.html` makes the banner.
- `npm run owner -- <username>`: makes that account the owner (Members screen, invite code). `scripts/e2e-owner.ts` tests it: the account on 5570 must be the owner while it runs.
- `scripts/clear-test-accounts.ts [--list]`: deletes the accounts made by device tests, recognised by their test email. Run it after testing, or they fill the owner's list.
- After changing server code run `npm run up` again, or the container keeps the old version.

## Security rules
1. Never write our own cryptography or protocol. Only libsignal, libsodium and SQLCipher. Call media: only WebRTC's own encryption, with its key fingerprints sent inside our encrypted messages.
2. No plaintext fallback. If encryption fails, the message is not sent.
3. Private keys never leave the device, enter JavaScript, or appear in logs or errors.
4. Never open the message database unless `PRAGMA cipher_version` returns a value.
5. Acknowledge only after a verified, durable local save.
6. Every server query is scoped to the authenticated device or account. The only exception is `/v1/owner`: it checks the owner mark first and returns only usernames, ids and joining dates.
7. Validate all input, including decrypted content: a contact can be malicious.
8. Push payloads and notifications carry no text, names or identifiers.
9. No secrets in Git, no sensitive data in logs, TLS in production.
10. Pin crypto dependencies exactly. After an upgrade re-run every native test, and re-check the argument order noted in `Vault.kt`.
11. Decrypted images must use `cachePolicy="memory"` and never the `placeholder` option of expo-image, which writes to disk.
12. API responses must not be cached. The end-to-end test scans the phone's files for both.

## Working rules
- Never claim something works without running it. Say what is a stand-in (`apps/mobile/test/world.ts` uses fake crypto).
- Fix root causes. Never call the app "unhackable" or "fully secure"; it needs an independent audit before public release.
- Not in version 1: groups, group calls, multiple devices, backups, web, stories. Do not block them.
