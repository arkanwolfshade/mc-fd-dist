# 0054. Sign uploaded backups, and refuse to restore an unsigned download

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

A restore replaces the whole database, accounts included. `restore.sh` checked that a downloaded file was a sound database, but not that this server had made it. Anyone able to add a file to the backup bucket, for example with a stolen storage token, could plant a database holding an admin login of their own and wait for a restore. The server's account cannot overwrite a backup (ADR 0015), but a new file with a newer name would be the one an admin picks.

## Decision

`backup.sh` signs every backup it uploads, and uploads the signature beside it as `<name>.sig`. `restore.sh` checks the signature of a backup it downloads, before it stops the app, and refuses one whose signature is missing or wrong.

- **The signature** is an HMAC-SHA256 over the file's name and its SHA-256 hash. The name is included so that an old backup cannot be passed off as a newer one.
- **The key** is `BACKUP_SIGNING_KEY` in the server's `.env`, with a copy in the maintainer's password manager. The containers do not get it.
- **The scripts sign, not the app,** because a release runs the new `backup.sh` while the old app is still running.
- **A missing key never stops a backup.** It is uploaded unsigned, with a warning. A malformed key makes the script fail, but only after the upload.
- **`--unsigned` skips the check,** for a backup made before this decision or a lost key. The runbook says to compare the upload time with the file's name first.
- **A copy already on the server is trusted,** because whoever can change it already controls the server.

## Alternatives considered

- **Sign with a key pair,** so that the server could check but not forge. The server both signs and restores, so it would hold both halves.
- **Sign with Google's key service (KMS).** The key could not be lost or copied, but a stolen server token could ask for signatures too, and it adds a paid service that a restore would depend on.
- **Trust the bucket's permissions alone.** That is what was in place, and one stolen token defeats it.

## Consequences

- Someone who can only write to the bucket can no longer get a planted database restored, unless an admin adds `--unsigned`.
- It does not protect against someone who controls the server: they have the key, and the database.
- The maintainer has one more secret to keep. If the server and the copy are both lost, the signed backups can be restored only with `--unsigned`.
- Every backup made before the key was set needs `--unsigned`. Nightly ones are kept for 365 days, so this ends about a year after signing begins.
- The bucket holds two files for each backup, and the same rules delete both.
