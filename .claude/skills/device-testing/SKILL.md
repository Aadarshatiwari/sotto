---
name: device-testing
description: How to run Sotto's emulator scripts - end-to-end, calls, screenshots, smoothness, README pictures - and clean up test accounts afterwards.
---

# Device testing

- Device scripts run in order and share the signed-in phones: `e2e`, `e2e-media`, `e2e-relogin`, `e2e-ui`, `e2e-account`. Keep the Mac awake (`caffeinate -i`).
- `scripts/look.ts`, then `look2.ts`: pictures of the screens in `artifacts/`. `look3.ts`, then `look4.ts`: gestures. `look5.ts <username on 5570>`, then `look6.ts`: GIFs, hold menu, nicknames, backgrounds. `smooth.ts <username on 5570> <username on 5572>`: scrolling speed in a long chat. To judge smoothness, turn animations on (`new Device(serial, name, true)`; the other scripts turn them off), record with `screenrecord`, and look at each frame with `scripts/art/filmstrip.swift <film.mp4> <out.png>`. The screen can't be read while recording or playing sound, so tap by position (`Device.voice`).
- `scripts/e2e-call.ts <username on 5570> [contact on 5572]`: real voice and video calls through the local relay (coturn). A running call can't be read (its clock ticks), so the script taps by position and reads the chat afterwards.
- `scripts/e2e-call2.ts <name shown on 5570> <name shown on 5572>`: calls in awkward moments (open menu, recording, network change). Run it after `e2e-call.ts`.
- `scripts/e2e-add-video.ts <name of B on 5570> <name of A on 5572> [old]`: a voice call that becomes a video call. `old`: the app on 5572 is from before 0.7.0.
- `scripts/demo.ts <photo.jpg>`: the README pictures, with invented people. Use a separate empty server and save emulator snapshots first. `docs/images/source/banner.html` makes the banner.
- `scripts/clear-test-accounts.ts [--list]`: deletes the accounts made by device tests, recognised by their test email. Run it after testing, or they fill the owner's list.
- `scripts/e2e-network.ts <name of B on 5570> <name of A on 5572> [switch | gap | dead]`: how quickly messages move after a change of network. `dead` expects the practice server on port 58180. Start emulators with `-read-only` when their own accounts must stay as they are.
- `scripts/e2e-leave.ts <name of B on 5570> <name of A on 5572> <large.jpg> [swipe]`: leaves the app during a slow upload. Practice server and `-read-only` emulators only.
- `scripts/e2e-push.ts <name of B on 5570> <name of A on 5572>`: messages and calls with the app in the background, closed and locked. Needs a build with `GOOGLE_SERVICES_JSON` and a practice server with `FCM_SERVICE_ACCOUNT_JSON`. `am kill` stands for a closed app; after `am force-stop` Android delivers no push at all.
