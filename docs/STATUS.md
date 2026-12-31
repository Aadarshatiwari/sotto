# Status, 25 December 2026

**Sotto is a working Android build, tested on emulators and briefly on one real phone. It is not ready for public launch.** The blockers are listed below. It has had no independent security audit, and passing tests do not prove that there are no flaws.

## Implemented and verified

Unless a row says otherwise: on macOS with two arm64 emulators (Android 17), the release-mode app and the local server.

| What | How | Result |
|---|---|---|
| Server: accounts, isolation between users, keys, delivery, media deletion, blocking, rate limits, leak scan, short-lived relay access for calls, owner's list and invites | `npm test -w @sotto/server` (real PostgreSQL, SeaweedFS, libsignal clients) | 44/44 |
| App logic: queue, crashes, retries, hostile content, timers, transfers, call logic | `npx vitest run` in `apps/mobile`. **Uses stand-in crypto, a stand-in server and stand-in call media** | 53/53 |
| Version 0.6.5: moving between networks. Two emulators, old and new version. After 45 s without network a message arrives in 2.0 s (was 20.6 s). When open connections go silent, sending takes 15.6 s (was 24.5 s) and the reply 2.1 s (was over 45 s). A clean switch from Wi-Fi was already fast. Not measured on a real phone | `scripts/e2e-network.ts` | done |
| Version 0.6.6: leaving the app while a photo is being sent on a slow connection. It arrives 38 s later, also when the app is swiped away; before, it waited until the app was opened again. Emulator only: some phone makers close background apps anyway | `scripts/e2e-leave.ts` | done |
| Version 0.6.7: notifications and ringing while Sotto is in the background or closed, through Google's real push service, and with the phone locked. The notification names nobody. Emulators only, about 1 s with a good connection | `scripts/e2e-push.ts` | 7/7 |
| Version 0.7.0: turning on the camera in a voice call, bright theme by default, Sotto's own emoji (from Android 10). The other person's camera never turns on by itself. The first message in an empty chat no longer hides behind the keyboard. Against 0.6.7 calls work both ways, and the video button explains that both need the newest version. Updating from 0.6.7 keeps the chats. Emulators only, no real phone yet | `scripts/e2e-add-video.ts`; again `e2e-call`, `e2e-call2`, `e2e-push` | 6/6; 12/12, 3/3, 7/7 |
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
| Version 0.4 calls: voice, video, camera off, on and flip, decline, giving up, chat during a call, call kept in the background, relay with a hidden IP address, no names or call details in logs | `scripts/e2e-call.ts` (emulators: fake camera, silent microphone) | 11/11 |
| Calls in awkward moments: ringing over an open menu, answering while recording a voice note, Wi-Fi to mobile data and back | `scripts/e2e-call2.ts` | 3/3 |
| Version 0.5: the owner sees who joined, invite code, removing a person; others don’t see it; changing a username | `scripts/e2e-owner.ts` | 8/8 |
| Version 0.4.1: own dialling tone and ringtone (`scripts/art/sounds.py`). Both repeat until the call is answered or ends, then stop | output level measured on an emulator; `scripts/e2e-call.ts` 11/11 on the published file. The other device scripts last ran on 0.4.0 | passed |
| Call screen complete about 0.17 s after the tap. Video arrives at about 8.5 pictures a second, the same as the emulator's fake camera makes by itself (8.6) | film and frame times, one run each | measured |
| Release build: 79 MB APK (65 MB before calls) (arm64), 16 KB aligned, refuses non-https server when `SOTTO_RELEASE=1`, colour contrast at least 4.5:1 | build tools and scripts | passed |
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
- Found by the owner on a real phone (0.4.0): the dialling tone seemed to sound only once. It was the library's phone tone: 2 seconds of sound, then 4 of silence (measured in the owner's recording).
- After the redesign: the keyboard covered the sign-in button, the recording meter froze, some avatars had no colour, and holding a link opened it instead of the menu.

- Calls (0.4): Mute pressed before the line was open only looked muted. A phone with a wrong clock did not ring. A call whose sending seemed to fail could keep ringing. After an app was closed during a call, calling again was refused as busy. A voice and a video call at the same moment could turn on a camera.
- The chat list could hide the newest chat above the top edge, and new contacts without messages were last.

### Version 0.5.1 (25 December 2026)
A call cut off by Android closing the app is now shown with its length, at most about 10 seconds short. On two emulators, with a separate local server: calls 12/12, messages 14/14, media 7/7, sign-in 2/2, screens 5/5, account 10/10, members 8/8. The phone file is the same code with another server address. Messages and the live connection also worked through a temporary Cloudflare Tunnel.

### Version 0.6.1 (25 December 2026)
Runs on the internet from the home computer: Cloudflare Tunnel and forwarder, Backblaze B2, ExpressTURN, Gmail. On two emulators with a separate practice server that used the real B2 and ExpressTURN accounts: messages 14/14, media 7/7, calls 12/12, one of them forced through the relay. Those ran on the same app code with another server address. The published file itself was only checked for updating an older version, keeping chats, and connecting through the internet address. Server 46/46. Version 0.6.2 only changes the address, because one internet provider kept answering that the first one does not exist; download links now last 24 hours, so a broken download can go on. Version 0.6.3 also runs on 32-bit phones (built, but not run on one). A sign-in code sent through the internet arrived in a Gmail inbox. Not verified: finishing a new sign-up on the real server, and any real phone. On 2026-12-25 B2's free download allowance ran out and photos could not be sent; files now wait on the home computer (`infra/home/files.yaml`). Checked through the public address with random test files of 0.45 and 8.4 MB: identical, continues after a break, refused without a link, gone after deletion. The website is online and was checked there. A Play Store bundle (0.6.4) with its own signing key builds; its signature, permissions, https-only setting and 16 KB alignment were checked, but **it has not been installed or tested on a phone, and nothing was submitted to Google.**

### Rented server (31 December 2026)
The server moved from the home computer to a rented one with `infra/home/server.yaml`. The database was identical before and after, by checksum; the break was 14 s. Checked there: health through both public addresses, storing and reading a 3 MB file, signing in to the mail account and to the push service, a database copy, and a restart (online again after 40 s). Not checked: a real phone on the new server.

## Implemented but not verified
- The Cloudflare setup (`infra/home`): tested with stand-ins only, not yet with a permanent tunnel, Backblaze, ExpressTURN or Gmail.
- The internet server (`infra/prod`). Tried once on a Mac with its own test certificates: https, live connection, message, a 12 MB file, refusal of unsigned links, and the relay (own address allowed, private networks and wrong passwords refused). **Not yet run on a real server**: `setup.sh`, real certificates, Gmail, the machine's firewall and the nightly backup.
- Calls on real phones: sound, echo, real cameras, headphones and Bluetooth, battery, and smoothness at 30 pictures a second.
- Ringing and notifications on real phones, after a restart, and after hours of deep sleep. Some makers (OPPO, Samsung, Xiaomi) stop background apps to save battery. A force-stopped app gets no push until it is opened. Calls outside the home network also need a public relay.
- A GIF forwarded with the keyboard open was once hidden behind it. The fix is reasoned: the fault did not come back in 8 tries without it.
- The chat list keeping the newest chat in view was seen on an emulator but has no test of its own.
- Version 0.4 on a real phone. On emulators the full test (38/38), the features (11/11), the gestures (6/6) and the calls (14/14) passed on the exact file on the download page. Smoothness films were made for 0.3.1, and films showed no jumps when opening a chat, opening the keyboard or sending.
- Answering from the notification with the app lock on: it should ask to unlock first. Not tested.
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
4. Hosting with TLS, and a mail provider.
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
