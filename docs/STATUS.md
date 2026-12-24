# Status, 24 December 2026

**Sotto is a working Android build, tested on emulators and briefly on one real phone. It is not ready for public launch.** The blockers are listed below. It has had no independent security audit, and passing tests do not prove that there are no flaws.

## Implemented and verified

Unless a row says otherwise: on macOS with two arm64 emulators (Android 17), the release-mode app and the local server.

| What | How | Result |
|---|---|---|
| Server: accounts, isolation between users, keys, delivery, media deletion, blocking, rate limits, leak scan | `npm test -w @sotto/server` (real PostgreSQL, SeaweedFS, libsignal clients) | 32/32 |
| App logic: queue, crashes, retries, hostile content, timers, transfers | `npx vitest run` in `apps/mobile`. **Uses stand-in crypto and a stand-in server** | 33/33 |
| Encryption on Android: tampering, replay, order, key change, file encryption, video conversion | `:secure-core:connectedDebugAndroidTest` (real libsignal, SQLCipher, libsodium) | 19/19 |
| Text: sign-up, requests, offline both ways, read state, safety numbers, delete for everyone, scans of server, phone files and logs | `scripts/e2e.ts` | 14/14 |
| Photo, video, voice note; GPS and description removed from a photo; server copy deleted; photo opens offline after a restart; voice note plays on vibrate | `scripts/e2e-media.ts` | 7/7 |
| Expired session: sign in again without losing history | `scripts/e2e-relogin.ts` | 2/2 |
| Document, app lock with a PIN, light theme and 1.6x text | `scripts/e2e-ui.ts` | 5/5 |
| Files at rest, storage screen, reaction, reply, timer setting, new phone, key-change warning, account deletion | `scripts/e2e-account.ts` | 10/10 |
| New design: chat search, swipe to reply, links ask before opening, jump to latest, moving video plays, swipe down closes a photo, voice note plays | `scripts/look3.ts`, then `scripts/look4.ts`; other screens checked by eye from `look.ts` and `look2.ts` | passed |
| Updating from the previous version (old database): chat and voice note survive, and a new message arrives | by script on two emulators, once | passed |
| Version 0.2: double tap to love, hold menu (reply, forward, save, copy, delete), built-in and gallery GIFs, nicknames, backgrounds. Hidden text is removed from GIFs; a photo background is encrypted on disk | `scripts/look5.ts`, then `look6.ts` | 11/11 |
| Version 0.3 look: brighter colours, new icon, row of recent people, message animation. Scrolling a chat of 110 messages: 3% late frames, 4% in version 0.2 (one run each, emulator only) | `scripts/smooth.ts`; screens checked by eye in both themes | passed |
| Release build: 65 MB APK (arm64), 16 KB aligned, refuses non-https server when `SOTTO_RELEASE=1`, colour contrast at least 4.5:1 | build tools and scripts | passed |
| One real Android phone (model not recorded) with an emulator, over Wi-Fi: sign-up, contact request, text both ways, photo from the in-app camera, 6-second voice note played in full, server copies deleted | by hand, `scripts/phone.sh` | passed |
| Same phone: message written offline sends itself later, app lock, scanning the safety-number QR code | by hand, **reported by the owner**, not observed by a test | worked |
| No secrets in Git history | gitleaks | none found |

The 30-day expiry was tested by changing timestamps, not by waiting.

### Found and fixed during testing
- Private screens could open while signed out.
- Usernames and photo previews were written unencrypted to library caches on the phone.
- A message could be lost if its two ids differed, or if a contact accepted and wrote at the same moment.
- An expired session (90 days at most) forced people to erase their history.
- A contact could block all your downloads with one file of false size.
- Approving a changed key could approve a newer key than the one shown.
- With the keyboard open, the chat could hide the message you had just sent.
- The app lock switch could not be reached with a screen reader.
- Found by the owner on a real phone: voice notes stayed silent on vibrate after recording one, a pale bar behind the navigation buttons, and a gap above the keyboard.
- Found by the owner on a real phone: the app did not feel smooth. The test phones had animations switched off, which hid it. A chat opened empty and then jumped, messages jumped after the keyboard, each letter and each send redrew the whole chat, and every voice note in view loaded a player. A reused row could also play another message's voice note.
- After the redesign: the keyboard covered the sign-in button, the recording meter froze, some avatars had no colour, and holding a link opened it instead of the menu.

## Implemented but not verified
- Version 0.3.1 on a real phone, above all how smooth it feels. On emulators the full test (38/38), the features (11/11) and the gestures passed on the same file, and films showed no jumps when opening a chat, opening the keyboard or sending.
- Push notifications: only the payload is tested. Needs a Firebase project. **Without it, messages arrive only while the app is running.**
- More than one real phone model, Android versions other than 17, and processors other than arm64.
- Block and report buttons in the app (the server side is tested).
- Low storage and interrupted transfers on a phone (tested in app logic only).
- Location removal from a video that has GPS data. The code checks for it, but no such video was tested.
- The redesign on a real phone. Voice waveforms with real sound (the emulator's microphone is silent), and the 1.5x and 2x playback speeds.
- A full pass with TalkBack, and speed with thousands of messages.
- The CI workflow, and the server with production settings behind TLS.

## Blocked: needs the owner
See [RELEASE.md](RELEASE.md).
1. Independent security audit.
2. Licensing advice: AGPL-3.0 with Google's push library, and with the App Store.
3. Check that the name "Sotto" is free.
4. Hosting with TLS, a mail provider and a Firebase project.
5. Upload signing key and Play Console account. The current APK is signed with a **public debug key** and allows http. Never distribute it.
6. Privacy policy, terms and an abuse contact, plus someone to handle reports.
7. iOS: needs Xcode and a Swift version of `secure-core`.

## Deferred
Groups, calls, several devices, encrypted backups, web, stories (as planned); hiding who talks to whom (sealed sender); key transparency; more than one server process.

## Remaining risks
- The server sees who messages whom and when.
- A malicious server could insert its own key for a new contact unless people compare safety numbers.
- Whoever controls someone's email can take over the username. They get no history, and contacts see a warning.
- Anyone can use up an email address's 5 codes an hour and delay that person's sign-in.
- Decrypted messages pass through JavaScript memory, and a compromised phone can read everything its user can.
- Dependencies: `npm audit --omit=dev` shows 4 moderate advisories in build tools (minimatch, semver). A high one (zod) is only in a test client.
- Android's photo picker can cut short a video that was overwritten under the same name. The app then shows an error and sends nothing.
