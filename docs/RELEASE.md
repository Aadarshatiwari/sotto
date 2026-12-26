# Release guide

Nothing here has been done yet unless [STATUS.md](STATUS.md) says so. Steps marked **owner** need your accounts, money or decisions.

## Before any public release
1. **Owner:** commission an independent security audit covering `modules/secure-core`, `src/core/engine.ts`, the server and the threat model. Fix the findings.
2. **Owner:** get licensing advice on AGPL-3.0 together with Google's FCM library, and on the App Store if you want iOS.
3. **Owner:** check that the name "Sotto" is free to use. It is a working name and no trademark search was done.
4. **Owner:** publish a privacy policy, terms and an abuse contact. Section 3 of the threat model lists what the server sees.
5. Test on several real phones, including an older one and one from a maker with strict battery limits.

## Chosen plan (25 December 2026)
Private testing for invited people, for the price of the Play Console account only: Play **internal testing** (up to 100 testers by email), one Oracle Always Free
machine (Ubuntu, Arm), DuckDNS, a Gmail account used only for sign-in codes, Firebase. On the machine: `sudo bash infra/prod/setup.sh <name>.duckdns.org`.
Open TCP 80, 443, 3478 and UDP 3478, 49160-49400 in Oracle's own network rules first. The setup covers points 1, 2, 6, 7 and 8 below and the call relay.
Play signs the app with its own key, so the test version must be removed first and its chats are lost.

## Free start from home, through Cloudflare
`bash infra/home/setup.sh` puts the server on this computer on the internet, with the accounts it already has. It needs a domain on Cloudflare. The computer must stay on and awake.
1. **Tunnel** (Networking, Tunnels): create one and copy its token. Add a published application: a one-level name such as `sotto.example.com`, service `http://server:8080`. The free certificate does not cover deeper names.
2. **Backblaze B2**: create a private bucket with the lifecycle setting “Keep only the last version”, and an application key for that bucket only, with read and write access. 10 GB free, no card. Cloudflare's free terms do not allow videos through the tunnel, so files go to B2 directly. B2 keeps old versions; `S3_VERSIONED=1` makes the server delete all of them. When its free daily download allowance is used up, B2 refuses every download until the next day (00:00 GMT) and photos cannot be sent. As a stopgap, set `FILES_ADDRESS` in `infra/home/.env` to the https address the app uses and run `setup.sh` again: encrypted files then wait on this computer and pass through the tunnel (`infra/home/files.yaml`). Only for a few friends and mostly photos, because of the terms above. Switch only while no file is waiting for delivery.
3. **ExpressTURN**: a free account, 1,000 GB a month. Its free plan has one fixed username and password, which every signed-in phone receives. Cloudflare's relay (`CF_TURN_KEY_ID`, `CF_TURN_TOKEN`) gives short-lived access instead, but may need a payment method.
4. **Gmail** account used only for Sotto, with an app password, for sign-in codes.

To keep the owner's own domain out of links and out of the app, `infra/home/front` is a small Cloudflare Worker with a free `workers.dev` address that passes everything on. It needs two secrets: `ORIGIN` (the tunnel's https address) and `FRONT_SECRET` (the same value as in `infra/home/.env`). `node scripts/split-app.ts <file.apk> <version> <folder>/public` prepares the app for its `/download`, so that app downloads do not use up Backblaze's free traffic (about three times what is stored). Without the forwarder, `node scripts/publish-app.ts <file.apk> <version>` puts the app behind the server's own `/download`; check the file first with `python3 -I scripts/find-in-app.py <file.apk> <word>`.
`node scripts/build-site.ts <folder>/public <https address> <contact email>` adds Sotto's website (`infra/home/front/site`): introduction, install steps, privacy policy, rules and account deletion, the last three of which Google Play asks for. It has no web chat. Google's own badge may be used only once the app is in the store.
To show the same website on the owner's own domain, deploy `infra/home/front/site.js` with `site.toml` (as `wrangler.toml`, with the real domain, next to `worker.js` and `public`). Its routes cover only the website's paths, so phones and the tunnel on that address are not affected.
Turn on “Only invited people” first. Files that were still waiting on the old storage are not moved.

## Server
1. Run `apps/server/Dockerfile` behind a reverse proxy that ends TLS and passes WebSockets. The server itself speaks plain HTTP and must not be reachable directly.
2. Set `NODE_ENV=production`, `TRUST_PROXY_HOPS` (exact number of proxies) and the variables in `infra/.env.example`. `S3_PUBLIC_ENDPOINT` must be https. Production refuses to start otherwise.
3. Use managed PostgreSQL and S3-compatible storage. Keep the bucket private. Turn off object versioning, or deleted media will survive.
4. Add a 31-day bucket lifecycle rule and abort incomplete uploads after 2 days, as a second line behind the cleanup job.
5. Keep database backups 7 days at most: they contain rows users have deleted.
6. Keep `EMAIL_PEPPER` safe and separate from the database. Losing it locks every account out; leaking it with the database exposes emails to guessing.
7. Run **one** server process. Sockets and rate limits are in memory; several processes need shared state first.
8. Turn off or shorten request logs at the proxy and host, which record IP addresses.
9. Use a real mail provider for `SMTP_URL` and set `MAIL_FROM`.

## Owner
After the owner has signed up, set the mark in the production database as `scripts/owner.ts` does locally. Then turn on “Only invited people” in Settings, Members, before sharing the address.

## Call relay
Without a relay, calls fail between many mobile networks. Run coturn on its own host with a public IP address.
1. Set `TURN_URLS` (for example `turn:calls.example.com:3478?transport=udp,turns:calls.example.com:5349?transport=tcp`) and the same long random `TURN_SECRET` for the server and coturn.
2. Start it with `--use-auth-secret --static-auth-secret=... --realm=... --external-ip=<public IP> --cert --pkey --no-multicast-peers --no-cli`. Open 3478 (UDP and TCP), 5349 and the relay port range.
3. Block private addresses, or the relay becomes a way into your network: `--denied-peer-ip=` for 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 and their IPv6 equivalents. Add `--user-quota` and `--total-quota`.
4. Its log holds IP addresses: keep it short or off. Video through the relay uses real bandwidth (roughly 1 to 2 GB an hour per call), which costs money.
5. Play Console: declare the microphone and camera foreground services, with a short video of a call.

## Push notifications
Android cuts the network of an app about 5 seconds after it leaves the screen, so **calls only ring in a closed app when push is set up.** `scripts/e2e-push.ts` tests it on two emulators with Google Play services.
1. **Owner:** create a Firebase project with an Android app for `app.sotto.messenger`.
2. Build with `GOOGLE_SERVICES_JSON=/path/to/google-services.json`. Put the service account JSON in the server's `FCM_SERVICE_ACCOUNT_JSON`. Commit neither.
3. Test on real phones with the app closed, the phone locked, and after a reboot. If a phone stays silent, allow Sotto to run in the background in its battery settings. An app that was force-stopped gets no push until it is opened again; that is Android's rule.

## Android build
1. **Owner:** keep a copy of the signing key folder (`sotto.jks` and `password.txt`, by default `~/.sotto-signing`) in a second safe place. Without it, installed apps can't be updated. Never commit it.
2. `SOTTO_API_URL=https://your-server scripts/build-store.sh` makes the bundle for Google Play and an APK with the same signature. Set `EXPO_PUBLIC_SOURCE_URL` to show a link to the source in Settings. `build-android.sh` signs with a **public debug key** instead: anyone could make a fake update for such an app, so use it only for tests.
3. Run the native tests and the two-emulator test against the same commit.
4. Raise `versionCode` in `app.config.ts` for every upload.
5. What to enter in Play Console is in [PLAY_STORE.md](PLAY_STORE.md). **Owner:** Play Console account, data-safety form (from section 3 of the threat model), content rating, and Play's testing requirements for new accounts.

## AGPL
Publish the exact source of every version you distribute, including build scripts, and set `EXPO_PUBLIC_SOURCE_URL` so the app links to it.

## iOS
Not built. It needs Xcode, a Swift implementation of the `SecureCore` interface in `modules/secure-core/src/index.ts`, and the licensing answer above.
