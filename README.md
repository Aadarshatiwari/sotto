<p align="center"><img src="docs/images/banner.png" alt="Sotto, a private messenger for Android, shown on three phones: chats, a conversation and a voice call"></p>

<p align="center"><b>A private messenger for Android. Messages, photos and calls are encrypted on your phone, and the server never sees what is inside.</b></p>

<p align="center">
<img src="https://img.shields.io/badge/Android-3DDC84?logo=android&logoColor=white" alt="Android">
<img src="https://img.shields.io/badge/React_Native-0.88-0C0A14?logo=react" alt="React Native 0.88">
<img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript, strict">
<img src="https://img.shields.io/badge/encryption-libsignal-FF7068" alt="Encryption by libsignal">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-FFB45C" alt="AGPL 3.0 license"></a>
</p>

<p align="center"><a href="#features">Features</a> · <a href="#how-it-works">How it works</a> · <a href="#run-it-yourself">Run it</a> · <a href="#testing">Testing</a> · <a href="#what-it-does-not-do-yet">Limits</a> · <a href="docs/THREAT_MODEL.md">Threat model</a></p>

---

*Sotto voce* means "in a quiet voice". Sotto is a complete messenger built around one rule: **your conversations live on your phones, not on a server.** The server passes on locked parcels it can't open, and deletes each one when it arrives, or after 30 days at the latest.

> [!IMPORTANT]
> Sotto is a working project, not a finished product. It has **not had an independent security audit**, so please don't rely on it for sensitive conversations yet.

## Features

<table>
<tr>
<td width="33%" align="center"><img src="docs/images/chat.png" alt="A conversation with a photo, a voice note and a heart reaction"><br><b>Rich chats</b><br><sub>Photos, videos, documents, voice notes, replies, reactions and read receipts</sub></td>
<td width="33%" align="center"><img src="docs/images/call.png" alt="A voice call in progress"><br><b>Voice and video calls</b><br><sub>Encrypted between the phones, with an option to hide your IP address</sub></td>
<td width="33%" align="center"><img src="docs/images/safety.png" alt="The safety number screen with a QR code"><br><b>Safety numbers</b><br><sub>Compare a code to check that nobody is in between</sub></td>
</tr>
<tr>
<td width="33%" align="center"><img src="docs/images/gifs.png" alt="A grid of Sotto's own animated stickers"><br><b>Original GIFs</b><br><sub>Drawn for Sotto and built in, so no search company sees what you look for</sub></td>
<td width="33%" align="center"><img src="docs/images/list.png" alt="The chat list in the dark theme"><br><b>Dark theme</b><br><sub>Chosen in Settings, or it follows the phone</sub></td>
<td width="33%" align="center"><img src="docs/images/light.png" alt="A conversation in the light theme"><br><b>Bright by default</b><br><sub>Original logo, sounds and backgrounds. Works with large text and is labelled for screen readers</sub></td>
</tr>
</table>

**Also included:** disappearing messages, delete for everyone, forwarding, nicknames, app lock, offline sending, invite-only sign-up, blocking and reporting.

## The website

<p align="center"><img src="docs/images/website.png" alt="Sotto's website: Say it quietly, over a drawing of two lit houses across a valley at dusk, with chat bubbles between them"></p>

A small static site with install steps, a privacy policy, rules and account deletion. It has no scripts, cookies or trackers, and the picture is an SVG drawn for Sotto. The source is in [infra/home/front/site](infra/home/front/site).

## How it works

<p align="center"><img src="docs/images/how-it-works.png" alt="Messages and files are locked on Maya's phone, pass through a server that cannot read them, and are opened on Leo's phone. The server deletes each one on delivery. Calls are encrypted between the two phones, directly or through a relay."></p>

| | How Sotto handles it |
|---|---|
| **Messages** | Encrypted with [libsignal](https://github.com/signalapp/libsignal), Signal's own library. Keys are made on the phone and never leave it. If encryption fails, nothing is sent. |
| **Photos and files** | Location data is removed from photos, then each file is locked with its own key before upload. The server's copy is deleted after delivery. |
| **Calls** | WebRTC. The key fingerprints travel inside the encrypted messages, so the server can't quietly join a call. |
| **On the phone** | Chats are kept in a SQLCipher database, with its key protected by the Android Keystore. |
| **Notifications** | Google's push service carries only an empty wake-up signal: no text, no sender name. |

No cryptography was invented for this project. The server does learn some things, such as who writes to whom and when. The [threat model](docs/THREAT_MODEL.md) lists everything it sees and every known weak point.

## Built with

| Part | Technology |
|---|---|
| App | React Native, Expo, TypeScript, Reanimated, FlashList |
| Native modules | Kotlin, libsignal, SQLCipher, libsodium, WebRTC |
| Server | Node.js, Fastify, WebSocket, PostgreSQL, S3-compatible storage |
| Infrastructure | Docker Compose, Caddy, coturn |

```text
apps/mobile      the app, with its native modules in apps/mobile/modules
apps/server      the server
packages         message formats shared by both
infra            local setup, and infra/prod for a small internet server
scripts          builds and tests that drive the real app
docs             plan, threat model, status and release guide
```

## Run it yourself

You need Node.js 24, Docker, JDK 17 and the Android SDK. The build script is written for macOS on Apple silicon.

```sh
npm install
npm run up                    # starts the server; sign-in codes appear at http://localhost:58025
npm run build:android:local   # builds the app for an Android emulator
adb install apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

This makes a test build, signed with a public test key. Don't share it. [docs/RELEASE.md](docs/RELEASE.md) explains how to make a real one.

## Testing

| What is tested | Checks |
|---|---|
| Server, with a real database, storage and encryption | 49 |
| App logic, with stand-ins for encryption and the server | 53 |
| Encryption on Android: tampering, replay, changed keys | 19 |
| The real app on two emulators: chats, media, calls, accounts | 58 |

The last group taps through the app the way a person would. It also searches the server, the phone's files and the logs for readable messages. [docs/STATUS.md](docs/STATUS.md) lists what has been checked and what has not.

```sh
npm test && npm run typecheck
```

## What it does not do yet

- It has had no independent security audit.
- Notifications and ringing with the app closed use Google's push service. They were tested on emulators; some phone makers may hold them back to save battery.
- There is no iPhone version. The app's shared code is written with iOS in mind, but it has not been built there.
- There are no group chats, linked devices, or encrypted backups. Losing the phone means losing its history.
- It has been tested mostly on emulators, and only briefly on one real phone.

Found a security problem? Please [report it privately](../../security/advisories/new) instead of opening an issue.

## License

[AGPL-3.0](LICENSE). Encryption by [libsignal](https://github.com/signalapp/libsignal) (AGPL-3.0). Typeface: [Figtree](https://github.com/erikdkennedy/figtree) (OFL). Emoji: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT) and [Noto Color Emoji](https://github.com/googlefonts/noto-emoji) (OFL). The logo, icon, GIFs and sounds were made for Sotto. Sotto is an independent project and is not connected to Signal. It was built with help from [Claude Code](https://claude.com/claude-code).

<p align="center">Made in Nepal 🇳🇵 by <a href="https://github.com/Aadarshatiwari">Aadarsha Tiwari</a></p>
