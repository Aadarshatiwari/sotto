# Sotto (working name)

End-to-end encrypted Android messenger. Messages and media are stored on users' phones; the server holds only ciphertext until delivery, for 30 days at most.

**Not ready for public use: it has not had an independent security audit.** See [the threat model](docs/THREAT_MODEL.md) for what it does and does not protect.

Needs Node 24, Docker, JDK 17 and the Android SDK.

    npm install
    npm run up          # server on :58080, sign-in codes at http://localhost:58025
    npm test

See [CLAUDE.md](CLAUDE.md) for Android commands and [docs/RELEASE.md](docs/RELEASE.md) for release steps. License: AGPL-3.0-only.
