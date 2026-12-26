# Google Play: what to enter

Prepared on 25 December 2026. Nothing has been submitted. Files are in `artifacts/store` (not in git): the app bundle, icon, banner and six screenshots.
`SOTTO_API_URL=https://<address> scripts/build-store.sh` makes the bundle again; it needs the signing key.

## Know before paying
- A personal account shows the owner's **legal name, country and developer email** in the store.
- A new personal account must run a **closed test with at least 12 testers for 14 days in a row** before the app can be public. Internal testing (up to 100 people by email) works before that, but does not count.
- The signature differs from the test versions handed out so far, up to 0.6.3. Everybody must remove Sotto once, and **their chats are lost**.
- Under Setup, App signing, choose to **use your own app signing key** and upload the one in `~/.sotto-signing`. Then the store version and the website's version have the same signature. If Google makes its own key instead, people can't switch between the two without losing chats. This choice can't easily be undone.
- Google reviewers must be able to sign in: under App access give them an email account made only for this, how to get its code, and an invite code if joining is set to invited people only.

## Listing
**Name:** Sotto: private messenger

**Short description (80 characters at most):** Private messages, photos and calls, encrypted from phone to phone.

**Full description:**

> Say it quietly.
>
> Sotto is a private messenger for the people you choose. Messages, photos and calls are encrypted on your phone and opened only on your friend's. The server can't read them.
>
> • Messages, photos, videos, documents and voice notes
> • Voice and video calls
> • Replies, reactions, forwarding and read receipts
> • Disappearing messages, and delete for everyone
> • Original GIFs, drawn for Sotto
> • Chat backgrounds, nicknames, dark and light themes
> • Safety numbers, to check that nobody is in between
> • App lock, blocking and reporting
> • No ads and no trackers
>
> Good to know: Sotto is a small project that has not had an independent security audit. The server can see who writes to whom and when, but not what. Chats are only on your phone: if you lose it or delete the app, they are gone.

**Category:** Communication. **Website, privacy policy, account deletion:** `/`, `/privacy` and `/delete` of the public address.

## Data safety
Check against section 3 of [THREAT_MODEL.md](THREAT_MODEL.md) before submitting.

| Question | Answer |
|---|---|
| Collects or shares user data | Collects. Not shared: the companies that carry it work as service providers |
| Encrypted in transit | Yes |
| Can users ask for deletion | Yes, in the app and on the website |
| Email address | Collected, required, for account management |
| User IDs (username) | Collected, required, for app functionality and account management |
| Messages, photos, videos, audio, files | End-to-end encrypted, unreadable to the server. Google's form does not count such data as collected; check its current wording |
| Other data: who writes to whom and when, contacts inside Sotto, reports | Collected for app functionality, fraud prevention and security |
| IP address | Used for rate limits; declare it as the form's current wording asks |
| Location, address book, advertising ID, analytics | Not collected |

## Other forms
- **Ads:** none. **Target age:** 13 and over; not for children.
- **Content rating:** communication app; people can talk to each other and share content; blocking and reporting exist.
- **Foreground services (microphone, camera, media playback):** keep a call or a voice note going when the user leaves the app. Google asks for a short video of a call.
- **Encryption export:** uses standard published encryption (libsignal, SQLCipher, WebRTC).

**Foreground services** (the Play Console asks about each): microphone and camera, to keep a call going in the background; data sync, to finish sending a photo, video or message after the person leaves the app. It runs only while something is unsent and shows a "Sending…" notification; short service, to keep an incoming call ringing for at most a minute.

**Full-screen intent** (the Play Console asks): only to show an incoming call on a locked phone.
