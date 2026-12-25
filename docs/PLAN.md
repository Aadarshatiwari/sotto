# Sotto: architecture and build plan

Status: **approved and built** (24 December 2026). [STATUS.md](STATUS.md) records what was verified. Changes made while building are listed in section 12.
Read with [THREAT_MODEL.md](THREAT_MODEL.md). Facts marked **[verified]** were checked on this machine or
at the primary source on that date. **[to check]** items have a milestone where they are settled.

## 1. Decisions that need your approval

1. **Encryption:** our own thin native module around Signal's official `libsignal` (section 3).
   It is AGPL-3.0, so in practice the app must be open source. If that is unacceptable, use OpenMLS.
2. **Stack change, MinIO to SeaweedFS for local storage.** MinIO's repository is archived and its README
   says "no longer maintained" **[verified]**. SeaweedFS is active, Apache-2.0 and S3-compatible (latest
   release 4.59) **[verified]**. The code uses only the S3 API, so production can be any S3 provider.
   The S3 features we use (presigned multipart, ranged reads) are tested in milestone 1 **[to check]**.
3. **TypeScript 6.0, not 7.1.** Expo SDK 58's template pins `~6.0.3` **[verified]**. One version repo-wide.
4. **No Redis in v1.** One server process with PostgreSQL is enough. Redis comes with a second instance.

### Questions (3)

1. **Can the app's full source be published under AGPL-3.0?** Yes: libsignal. No: OpenMLS, which changes
   milestones 2 and 3 and needs a custom Rust bridge.
2. **Is the Apple App Store a firm goal?** AGPL and App Store terms are widely considered to conflict. The
   exception Signal published covered an older library, and I found none for current libsignal. If firm, get
   written permission from Signal or legal advice before milestone 3, or choose OpenMLS.
3. **Is Google's push service (FCM) acceptable?** Default: yes, with an empty wake-up signal. Google would
   see that a device was notified and when. FCM also pulls in proprietary Google libraries, whose
   combination with AGPL code needs a licensing check. Without FCM we need a persistent foreground
   connection, which costs battery and shows a permanent notification.

These are engineering readings of the licenses, not legal advice.

## 2. This machine [verified]

| Item | State | Action, milestone 1 |
|---|---|---|
| Apple Silicon, 15 cores, 24 GB RAM, 693 GB free | Good | None |
| Node 24.22.3, npm 11.19.1, git, Homebrew | Good | Use npm workspaces |
| Docker 29.10, Compose 5.8 | Installed, not running | Start Docker Desktop |
| Android Studio, SDK platform 37, build-tools, NDK 27.1, emulator | Installed, not on PATH | Set `ANDROID_HOME` |
| Java | No system JDK. Android Studio bundles 25 | Install JDK 17 |
| Two existing virtual devices | One appears to belong to another project | Leave both; create two for this app |
| Emulator image | Play Store image only | Add a `google_apis` image, which allows root for storage inspection |
| Xcode | Missing, command-line tools only | iOS cannot be built or tested here until installed |
| Rust | Missing | Needed only for OpenMLS |

## 3. Encryption library comparison

| | A. React Native wrapper | B. Own thin module on libsignal | C. OpenMLS |
|---|---|---|---|
| What | `react-native-libsignal-client` 0.1.44 | Kotlin/Swift over Signal's official libraries | Rust MLS (RFC 9420) plus our own bridge |
| Maintenance | **Repository archived**, last push Dec 2025, pins libsignal 0.70.0 | libsignal 0.110.0 released 18 Dec 2026, very active. We maintain the module | Active, 0.9.0 in Aug 2026 |
| Review | None found | Extensive published formal analysis; no complete conventional audit report found | SRLabs audit: 8 issues, 1 high; one low issue was still open in the post. Seven advisories listed, newest Oct 2026 |
| Key exposure | Exposes private-key functions to JavaScript | Private keys stay in native code | Can stay in native code |
| License | AGPL-3.0 | AGPL-3.0 | MIT |
| Android | Yes | Official prebuilt library, min API 23, 4 CPU types | Built in CI but **not tested** there |
| iOS | Yes | Official Swift library and prebuilt framework; needs Expo integration work | Built in CI but not tested there |
| 1-to-1 offline start | Yes | Native fit: prekeys, out-of-order handling, post-quantum key agreement | Possible; needs key packages and strict commit ordering |
| Groups later | Partial | Sender keys, or pairwise sending | **Best**: designed for groups |

`@react-native-mls/react-native-mls` was also checked: active, Apache-2.0, but 0 stars and built on mls-rs
rather than OpenMLS. Too new to carry this app's security.

**Recommendation: B.** It has the strongest protocol evidence, fits 1-to-1 messaging and keeps private keys
out of JavaScript. The costs are real: Signal says use outside Signal is "unsupported" and APIs may change
without notice. We pin an exact version, keep the module small and re-run the protocol tests on upgrades.

**AGPL duties if we choose B:** publish the complete corresponding source of the distributed app, including
our changes and build scripts, under AGPL-3.0; keep notices; show a source link in the app. Our server only
moves opaque bytes and does not link libsignal, but I recommend the same license for it. The integration
tests use Signal's Node package, which is also AGPL.

## 4. Architecture

```
 Phone A                                   Server                         Phone B
 React Native UI                     Fastify API + WebSocket              (same as A)
   | plaintext for display            |  PostgreSQL: accounts, public
 Message DB (SQLCipher)               |  keys, queued ciphertext
   |                                  |  S3 storage: encrypted media
 Native "secure-core" module  <-TLS-> |  Cleanup job
   libsignal, media encryption        |
   Vault DB (SQLCipher)               +--> FCM: empty wake-up only
   key wrapped by Android Keystore
```

**Versions [verified on npm]:** Expo SDK 58.1 with React Native 0.88.2 and React 19.3.0 (React Native 0.89.1
is newer, but Expo pins 0.88.2), Fastify 5.12, `@fastify/websocket` 11.3, zod 4.6, pg 8.23, kysely 0.29,
node-pg-migrate 9.0, vitest 5.1, FlashList 2.3, Reanimated 4.7.1. The lockfile pins exact versions.

### The secure-core native module

It is the only code that touches private keys. JavaScript calls narrow operations: `createIdentity`,
`getPublicBundle`, `startSession`, `encrypt`, `decrypt`, `safetyNumber`, `encryptFile`, `decryptFile`, `wipe`.
No operation returns a private key.

- **Vault:** identity key, prekeys and session state live in a SQLCipher database. Its random 256-bit key is
  wrapped by a non-exportable Android Keystore key (StrongBox when present). Keystore cannot run the Signal
  protocol itself, so unwrapped keys are briefly in app memory during use.
- **Crash-safe receiving:** decryption, the ratchet update and saving the result to an inbox table commit in
  one transaction. JavaScript copies the message to the message database, confirms, and only then
  acknowledges to the server. A crash at any point causes a retry, not a loss.
- **Crash-safe sending:** ciphertext is saved to an outbox in the same transaction as the ratchet update.
  Retries resend identical bytes with the same message ID, and the server ignores duplicates.
- **iOS:** same TypeScript interface with a Swift implementation. Built once Xcode is available.

### Sessions and keys

- Registration uploads public keys only: identity key, signed prekey, 100 one-time prekeys, 100 one-time
  post-quantum (Kyber) prekeys and one last-resort Kyber prekey.
- The client replenishes below 25 and rotates signed and last-resort prekeys weekly, keeping old private
  halves for 30 days for delayed messages.
- Clients verify prekey signatures. The server hands out each one-time prekey once, atomically.
- Duplicates are dropped. Out-of-order messages use libsignal's stored message keys, within its limits.
- **Undecryptable message:** show a placeholder, build a fresh session and send an *encrypted* resend
  request. Limited per contact to prevent loops.
- **Changed identity key:** warn in the chat and pause sending until the user accepts the new key. Any
  "verified" mark is cleared.
- **Any encryption error:** the message stays local as "Not sent". There is no plaintext send path, and the
  server schema has no field for one.

### Media

1. Compress photos by re-encoding, which drops EXIF/GPS. A test parses the output to prove it.
2. Encrypt in chunks with libsodium's `secretstream` (XChaCha20-Poly1305) and a new random key per file. It
   streams, so large files never load fully into memory, and detects truncation and reordering.
3. Upload ciphertext in resumable parts using short-lived presigned URLs.
4. Send the file key, SHA-256 of the ciphertext, size, type and thumbnail inside the encrypted message.
5. The recipient downloads (resumable), checks the hash, authenticates every chunk, saves, then acknowledges.
6. The server deletes the object after the last recipient acknowledges, or at 30 days at the latest.

- Files stay encrypted on the device; their keys are in the message database. Photos are decrypted in memory.
  Video and documents need a temporary decrypted copy in private cache, deleted on close and at app start.
- Defaults: photos 25 MB, other files 100 MB. Free space is checked before a transfer.
- Documents are sent unmodified, so the app warns that they may contain their own metadata.
- Library: Swift Sodium supports `secretstream` **[verified]**. Lazysodium for Android was last released in
  May 2025, so its maintenance, 16 KB page support and license are settled in milestone 5 **[to check]**.

### Local message database

`expo-sqlite` with `useSQLCipher`. Expo documents that if SQLCipher is missing from the build, the key is
**silently ignored and data is stored unencrypted** **[verified]**. The app therefore checks
`PRAGMA cipher_version` at every start and refuses to open without it; a test inspects the raw file too.
The random key is held in Keystore/Keychain, but passes through JavaScript when the database opens.

Android backup is off (`allowBackup=false`) with explicit cloud and device-transfer exclusions. iOS uses
this-device-only Keychain items and backup-excluded files.

### Push

The server calls FCM directly, not through Expo's push service, avoiding another third party. The payload is
only a wake signal. The app then syncs, and even its local notification says just "New message".

## 5. Folder structure

```
apps/mobile/            Expo app
  app/                  screens (expo-router)
  src/{features,db,sync,ui,theme}
  modules/secure-core/  android/ (Kotlin), ios/ (Swift), src/ (TypeScript interface)
apps/server/
  src/{routes,ws,services,jobs,db,push,storage}
  migrations/  test/
packages/protocol/      shared zod schemas and wire types
tests/e2e/              headless clients using real libsignal; leak scanner
infra/                  compose.yaml, .env.example
docs/                   PLAN.md, THREAT_MODEL.md, decisions/
CLAUDE.md               project rules, commands, security rules (milestone 1)
```

## 6. Database schema

### Server (PostgreSQL)

| Table | Main columns | Notes |
|---|---|---|
| `accounts` | id, username (unique), email_hmac (unique), created_at | Email stored only as a keyed hash |
| `email_codes` | email_hmac, code_hash, attempts, expires_at | 10 minutes, 5 attempts |
| `devices` | id, account_id (**unique in v1**), registration_id, identity_key_pub, push_token | Dropping the unique rule allows multi-device later |
| `sessions` | token_hash, device_id, last_used_at, expires_at, revoked_at | Random token, only its hash stored |
| `signed_prekeys`, `one_time_prekeys`, `kyber_prekeys` | device_id, key_id, public_key, signature | Public halves only |
| `contacts` | requester_id, addressee_id, state | pending, accepted |
| `blocks` | blocker_id, blocked_id | Enforced by the server |
| `reports` | reporter_id, reported_id, reason, created_at | No message content |
| `envelopes` | id, sender_device, recipient_device, client_msg_id, type, ciphertext, created_at, expires_at | Deleted on acknowledgement or at 30 days; unique (sender_device, client_msg_id, recipient_device) |
| `media_objects` | id, owner_device, storage_key, byte_size, state, expires_at | 30 days maximum |
| `media_recipients` | media_id, device_id, acked_at | Already supports several recipients |

### Device

- **Vault (native only):** identity, prekeys, sessions, contact identity keys, inbox, outbox.
- **Message database:** `contacts`, `chats` (including disappearing timer), `messages` (unique message ID,
  state, reply_to, expires_at), `reactions`, `attachments` (path, file key, hash, state), `transfers`,
  `settings`.

## 7. API

All input is validated with zod. Every route except the two email routes and health needs a session, and
every query is scoped to that session's device.

- `POST /v1/auth/email/start`, `POST /v1/auth/email/verify`, `POST /v1/auth/logout`
- `POST /v1/accounts` (username), `DELETE /v1/accounts/me`
- `PUT /v1/keys`, `GET /v1/keys/count`, `GET /v1/keys/:accountId` (accepted contacts only)
- `PUT /v1/accounts/me/username`
- `GET /v1/owner`, `PUT /v1/owner/joining`, `DELETE /v1/owner/people/:id` (the owner only; 404 for everyone else)
- `GET /v1/users/:username` (exact match only, strictly limited)
- `POST /v1/contacts/requests`, `POST /v1/contacts/requests/:id/accept` or `/decline`, `GET /v1/contacts`
- `PUT` or `DELETE /v1/blocks/:accountId`, `POST /v1/reports`
- `POST /v1/messages`, `GET /v1/messages`, `POST /v1/messages/ack`
- `POST /v1/media`, `/v1/media/:id/parts`, `/complete`, `/ack`; `GET /v1/media/:id/url` (recipient only)
- `PUT /v1/push-token`
- `GET /v1/ws`: `message.send`, `message.deliver`, `message.ack`, `contact.update`, `keys.low`

The app authenticates the WebSocket with a header, never a URL parameter. The single tick means the server
accepted the message. Delivered and read states are encrypted messages from the recipient, so the server is
not told they are receipts. Edits such as "delete for everyone", reactions and timers travel the same way.

**Sessions:** 30 days idle, 90 days maximum, revocable. **Signing in on a new phone** revokes the old device,
deletes its queue and creates new keys, so contacts see a key-change warning.

## 8. Milestones

Each ends with tests run, a commit, instructions to try it and a stop for your go-ahead.

| # | Delivers | Proof required |
|---|---|---|
| 1 | Monorepo, `CLAUDE.md`, one-command local server, CI, development build | Health check passes; app opens on an emulator; storage and native-build checks |
| 2 | Email code sign-up, usernames, sessions, contacts, key registration | Authorization and rate-limit tests; database holds public keys only |
| 3 | Encrypted text between two emulators, safety numbers, key-change warning | Tamper, replay and reorder tests; leak scan of database and logs; minified release build also works |
| 4 | Encrypted database, offline queue, reconnect, message states | Raw file unreadable; history opens offline after restart; crash tests at each send and receive step |
| 5 | Encrypted photos, storage screen | EXIF test; tampered file rejected; server copy gone after delivery and expiry; interrupted transfer resumes |
| 6 | Video, documents, voice, push, replies, reactions, deletion, timers, app lock, block and report, account deletion | Push payload inspected; account deletion leaves no rows or objects |
| 7 | UI polish, accessibility, security review, signed Android build | Full test suite on the release build; written list of remaining risks |

A local mail catcher shows sign-up codes in development. CI runs type checks, lint, tests, dependency and
secret scanning; it needs a remote Git host, which you would choose.

## 9. Main technical risks

- **Release builds:** Expo 58 turns on R8 code shrinking by default **[verified]**, which can break native
  library calls. Hence the release build check from milestone 3, not 7.
- **App size:** libsignal's arm64 library is 135 MB before symbol stripping **[verified]**. We strip it, drop
  the test library and measure the result in milestone 3.
- **Two SQLCipher copies** (vault and message database) may clash, most likely on iOS. Tested in milestone 4;
  the fallback is moving the message database into secure-core.
- **Expo 58 and compile SDK 37 toolchain:** JDK choice is confirmed by the first native build.
- **Background delivery:** some Android manufacturers restrict it. Messages then arrive on opening the app.

## 10. Defaults chosen

Android 7+ (as reported for Expo 58; confirmed in milestone 1). Messaging requires an accepted contact request.
Undelivered messages expire after 30 days and show as not delivered. The cleanup job runs every 10 minutes and
at startup. Messages are padded to hide exact length. App name, logo and design direction come in milestone 1
as original proposals.

## 11. Sources

- libsignal: https://github.com/signalapp/libsignal
- Archived wrapper: https://github.com/p-num/react-native-libsignal-client
- OpenMLS: https://github.com/openmls/openmls and its audit post: https://blog.openmls.tech/
- PQXDH verification: https://www.usenix.org/conference/usenixsecurity24/presentation/bhargavan
- Double Ratchet analysis: https://eprint.iacr.org/2026/727
- Post-quantum ratchet verification: https://cryspen.com/post/signal-spqr-verification/
- Signal's older App Store exception: https://signal.org/blog/license-update/
- Expo 58: https://expo.dev/changelog/sdk-58
- expo-sqlite: https://docs.expo.dev/versions/v58.0.0/sdk/sqlite
- MinIO notice: https://github.com/minio/minio; SeaweedFS: https://github.com/seaweedfs/seaweedfs

The formal-analysis papers and OpenMLS audit were read as search summaries, not in full.

## 12. Changes made while building

- **Name:** working name "Sotto". The plan's questions were answered with the recommended defaults: AGPL-3.0, Android first, empty FCM wake-ups.
- **WebSocket carries only hints** ("something is waiting"). All data moves over HTTP, so there is one code path to secure and test.
- **Plain SQL with `pg`** instead of kysely and node-pg-migrate. The queries are few, and it removes two dependencies.
- **Session token and message-database key live in the native vault**, so `expo-secure-store` was dropped.
- **Media transfers run in native code**, streaming between disk and socket with resume.
- **`one_time_prekeys`, `signed_prekeys` and `kyber_prekeys` became one `prekeys` table** with a `kind` column. `storage_deletions` was added: a database trigger queues every removed file, so a storage outage delays deletion but cannot lose it.
- **Envelopes also carry the sender's random message ID**, so a phone that cannot decrypt a message can ask for it again.
