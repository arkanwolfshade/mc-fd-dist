# 0043. Prefer post-quantum key exchange where clients support it

- **Status:** Accepted
- **Date:** 2026-12-03

## Context

The maintainer asked that ML-KEM and ML-DSA be used instead of elliptic-curve and Diffie-Hellman schemes wherever that is possible and appropriate. The worry is "harvest now, decrypt later": someone records traffic today and decrypts it once a quantum computer exists. That matters for key exchange. It does not matter for signatures, which only have to hold at the moment they are checked.

Where the project does public-key cryptography, and what is possible today:

- **Browsers to Caddy.** The Caddyfile has no `tls` block, so Caddy 2.11.9 uses its defaults: the hybrid **X25519MLKEM768** group first (ML-KEM-768 together with X25519), with X25519 for clients that lack it. The certificate is an ECDSA one from Let's Encrypt. Let's Encrypt does not issue ML-DSA certificates and browsers do not accept them.
- **Deploy SSH** (`deploy/aws/release-on-server.sh`, `deploy/gcp/release-on-server.sh`). The runner and the Ubuntu 24.04 servers both run OpenSSH 9.6, whose default key exchange is the post-quantum hybrid **sntrup761x25519**. ML-KEM in SSH (`mlkem768x25519-sha256`) needs OpenSSH 9.9 or later on both ends. OpenSSH has no ML-DSA key type. A deploy sends only compose files and scripts, never secrets.
- **Run by others:** AWS and Google API calls, the Identity-Aware Proxy tunnel, the S3 uploads of backups, GitHub's commit signatures (ADR 0025) and the build attestations (ADR 0029). The provider picks the algorithms.
- **Not affected:** Argon2id for passwords, SHA-256 for session tokens, and AES-256 at rest. Symmetric ciphers and hashes are not what a quantum computer breaks the way it breaks key exchange, so there is nothing to replace.

## Decision

- **HTTPS keeps Caddy's defaults.** They already prefer X25519MLKEM768, and later Caddy versions will add stronger groups without an edit here. The Caddyfile does not list `curves`.
- **The smoke test checks it.** `deploy/smoke-test.sh` starts the pinned Caddy image with our Caddyfile and a certificate for `localhost`, and connects with an OpenSSL 3.5 client that offers only X25519MLKEM768. CI fails if Caddy cannot negotiate that group, for example after a Caddy update or a `tls { curves ... }` edit.
- **Certificates stay ECDSA** until Let's Encrypt issues ML-DSA certificates and browsers accept them.
- **SSH stays on OpenSSH's default.** It is already a post-quantum hybrid, and it moves to ML-KEM by itself once the servers and the runner have OpenSSH 9.9 or later.
- **Anything a provider controls is out of scope.**

## Alternatives considered

- **List `curves x25519mlkem768 x25519` in the Caddyfile:** makes the order visible, but freezes the list, so new groups from Caddy updates would not be used until someone edits it.
- **Require ML-KEM only:** older iPads and phones, and Safari before iOS 26, could not reach the site at all. Stations run on such devices.
- **Pin the SSH key exchange:** OpenSSH 9.6 rejects a `KexAlgorithms` list that names `mlkem768x25519-sha256`, which it does not know, and listing only `sntrup761x25519` freezes it the same way as the Caddy list.
- **Move the servers and runners to Ubuntu 26.04 now, for ML-KEM in SSH:** a larger change to both deploy targets for little gain over sntrup761x25519, which is also post-quantum.

## Consequences

- A browser without ML-KEM still connects, with classical X25519. The check guards the server's side only, not what a person's device offers.
- The check uses `alpine/openssl`, pinned by digest (3.5.9). Dependabot does not move it, so update it by hand when the pinned version gets old, as with the ZAP image in `deploy/dast.sh`.
- Revisit when Let's Encrypt offers ML-DSA, when the deploy targets move to Ubuntu 26.04 or later, or when OpenSSH ML-DSA keys exist.
