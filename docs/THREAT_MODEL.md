# Sotto: threat model

Status: built (24 December 2026). [STATUS.md](STATUS.md) says which claims were tested and how. The app must have an independent security audit before public release.

## 1. What we protect

- Content of messages, photos, videos, documents, voice notes and calls
- File names, captions, reactions, replies and read states
- Private keys, session state, file keys and local database keys
- Message history and media stored on the phone
- Accounts, against takeover and access by other users

## 2. From whom

| Attacker | Protection | What remains |
|---|---|---|
| Someone watching the network | TLS, plus end-to-end encryption inside it | They see that the app is used, timing and volume |
| Someone who steals the server database or storage | Only ciphertext and public keys; emails as keyed hashes | The metadata in section 3 |
| A curious or compromised server operator | Cannot read content or forge messages in an established session | Sees metadata; can drop or delay messages; **can substitute keys for new contacts** (section 4) |
| Another user | Authorization on every request; contact approval; blocking | Can guess usernames, at a limited rate |
| Someone tampering with messages or files | Authenticated encryption, file hash, duplicate detection | Can still block delivery |
| Someone who steals keys at one moment | Forward secrecy limits past exposure; the ratchet recovers after new exchanges | Stored history and anything readable during the compromise |
| A thief with a locked phone | Encrypted databases and media, keys tied to Android Keystore | Depends on phone lock, hardware and patch level |
| Google push service | Empty wake-up signal | Sees device token and timing, so when someone receives messages or calls |
| Cloud backup provider | Keys and messages excluded | Copies the user saves to the gallery |

## 3. What the server can see

**Stored**
- Username, account creation time and a keyed hash of the email address
- Public keys, registration ID and push token
- Contact requests, accepted contacts and blocks: **effectively the user's social graph**
- Reports: who reported whom and the reason
- For each waiting message: sender, recipient, time, encryption message type, a random message ID and padded size
- For each waiting file: owner, recipient, time, size and whether it was downloaded
- Session creation and last-used times
- Which account is the owner, whether joining needs an invite, and the current invite code in readable form

**Seen while operating**
- IP address, app version, and when a user is connected
- The email address at sign-in, while sending the code. The email provider sees it too
- Who messages whom and when, even after the rows are deleted
- Whether a message should wake the other phone. Receipts, reactions and timer changes don't, so the server can tell those from the rest
- Calls look like messages to it, but the timing and a request for relay access show that a call is likely. The relay (coturn) sees both IP addresses, the times and the amount of data

**The owner** is one account, chosen on the server itself with `npm run owner` and never through the API. In the app it sees
every username and joining date, can require an invite code, and can remove accounts. It does not see emails, contacts, who
writes to whom, or any content. People are told this when they pick a username and in Settings. Whoever takes over the owner's
email or unlocked phone gets the same powers. An invite code can be passed on: it limits who joins but does not prove who they are.

**Usernames can change**, and an old one becomes free for others. A chat belongs to the account, not to the name, and shows a note
when a contact's name changes. Safety numbers stay the same. A name alone never proves who someone is.

**With the Cloudflare setup (`infra/home`)** Cloudflare ends the https connection. It can then see what the server sees while
operating, including IP addresses, usernames, the email address and code at sign-in, and session tokens: whoever controls it could act as
a signed-in phone towards the server, but still not read messages, files or calls. Backblaze holds the waiting encrypted files
and sees who fetches them by IP address. ExpressTURN relays calls and sees what coturn would. Its free plan has one password for all: any
signed-in user could use up its traffic, but not listen to calls. Google sees the addresses that sign-in codes are sent to. With `FILES_ADDRESS` set, the home computer holds them instead, and they pass through Cloudflare, still encrypted. The server passes on only links that the storage itself signed.

**Never sent to it:** plaintext, file names, captions, thumbnails, file keys, private keys or safety-number
results. It is not told which messages are receipts or reactions, though timing and size may suggest it.

**Logs** use an allowlist: route, status, duration and a random request ID. No bodies, tokens, emails, usernames
or message IDs. Full IP addresses are used for rate limits in memory and not logged by the app; hosting
providers may keep their own logs.

**Retention:** messages until acknowledged, media until every recipient has it, both 30 days at most. The
cleanup job runs every 10 minutes, so removal can lag slightly. Production database backups would outlive
these deletions, so their retention must be short (proposed: 7 days) and disclosed.

## 4. What we do NOT protect against

1. **A compromised phone.** Malware, a rooted system or spyware can read what the user can read.
2. **An unlocked phone in someone else's hands.** App lock helps, but in version 1 it is a screen gate and does
   not add a second encryption key.
3. **A malicious server, if nobody compares safety numbers.** The first key is trusted on arrival. A malicious
   server could insert its own for a new contact. Comparing safety numbers or QR codes in person detects this;
   there is no key transparency log in version 1.
4. **The recipient.** They can take screenshots, copy, photograph or forward. "Delete for everyone" and
   disappearing messages are requests honoured by the app, not guarantees.
5. **Metadata analysis.** The server knows who talks to whom and when. Sealed sender is not in version 1.
6. **Email account takeover.** Someone who controls the email can take over the username. They get no history,
   and contacts see a key-change warning, but only if they pay attention to it.
7. **Gallery copies and exported files.** Once saved outside the app, its protection no longer applies.
8. **A lost phone.** History is lost permanently in version 1. Sign-up states this clearly.
9. **Denial of service**, censorship or blocking of the service.
10. **Supply-chain compromise** of dependencies, build tools or the app store. Pinning and scanning reduce this.
11. **Forensic recovery.** Flash storage may retain deleted data. It is encrypted, but erasure is not certain.
12. **Metadata inside documents.** Photos are cleaned, and GIFs lose comments and app data; documents are sent unchanged, with a warning.

13. **IP addresses in calls.** Phones connect directly when they can, so the person you call can learn your IP address, and with it your
    rough location. Nothing is revealed before you answer. "Hide my IP address in calls" in Settings sends everything through the relay instead.

**Calls** use WebRTC, which encrypts sound and video between the two phones (DTLS-SRTP). The fingerprints of its keys travel only inside
our end-to-end encrypted messages, so neither the server nor the relay can put itself in the middle unless it already replaced a contact's
identity key (point 3). A chat paused by a key change neither rings nor calls. Call media is not covered by libsignal's post-quantum
protection. WebRTC is a large native library that handles data from contacts, which adds attack surface: keep it up to date.
In a voice call either person can turn on their camera. That never turns on the other person's camera.
Connection details are deleted from the phone when a call ends; the chat keeps the kind, time and length.

Forwarded files are encrypted again with a new key. Nicknames and chat backgrounds never leave the phone. Up to 24 MB of recently seen photos and the last chats opened stay
decrypted in memory, never on disk. Photos are dropped when the app goes to the background, chats when anything in them changes. The built-in
GIFs ship with the app: there is no online GIF search, because it would show another company what people look for.

**Exposure we accept by design**
- Decrypted messages, file keys and the message database key pass through JavaScript memory, which cannot be
  reliably wiped. Identity, prekey and session private keys do not: they stay in native code.
- Opening a video or document creates a temporary decrypted file in private storage. A crash can leave it
  until the next app start.
- libsignal's post-quantum protections cover its message protocol, not every part of the app.

## 5. Security rules

These are also in `CLAUDE.md`.

1. Never write our own cryptography or protocol. Use only libsignal, libsodium and SQLCipher.
2. No plaintext fallback. If encryption fails, the message is not sent.
3. Private keys never leave the device, enter JavaScript or appear in logs or errors.
4. Never open the message database unless SQLCipher is confirmed active.
5. Acknowledge only after a verified, durable local save.
6. Every server query is scoped to the authenticated device.
7. Validate all input, including decrypted content: a contact can be malicious.
8. Push payloads carry no text, names or identifiers.
9. No secrets in Git. No sensitive data in logs. Production requires TLS.
10. Pin dependencies; review and re-test every libsignal, libsodium and SQLCipher update.

## 6. How claims are tested

| Claim | Test | Milestone |
|---|---|---|
| Server holds no plaintext or private keys | Send unique marker text and files, then scan database, storage and logs | 3, 5 |
| Tampering is rejected | Flip bytes in messages, files and file order; truncate files | 3, 5 |
| Replay and reordering are safe | Deliver twice, reversed and with gaps | 3 |
| Users are isolated | Try every route with another user's identifiers | 2 onward |
| No plaintext fallback | Force encryption failures and check that nothing is sent | 3 |
| Local data is encrypted | Pull raw files from a rooted emulator and search for markers | 4, 5 |
| Server copies are deleted | Acknowledge, and separately move the clock past 30 days | 5 |
| Push has no content | Capture the outgoing payload | 6 |
| Account deletion is real | Search all tables and storage for the account afterwards | 6 |

Passing these tests shows the listed behaviours work. It does not prove the absence of other flaws.
