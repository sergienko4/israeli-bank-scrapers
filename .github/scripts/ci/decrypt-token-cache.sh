#!/usr/bin/env bash
# decrypt-token-cache.sh — decrypt a bank's long-term OTP JWT from the
# encrypted Actions-cache payload into the plaintext file that
# src/Tests/E2eReal/TokenCache.ts reads via `<tmpdir>/<bank>-token.cache`.
# The payload arrives from the token hand-off job, which restores the
# cache away from this job's secrets.
#
# Why: GitHub Actions cache content is accessible to any contributor
# with repo read access via PR jobs (the repo is PUBLIC). Bank JWTs
# must therefore travel through the cache as ciphertext. GPG symmetric
# encryption with AES-256 + MDC packet gives authenticated encryption
# (tamper detection); preferred over `openssl enc -aes-256-cbc` which
# is not authenticated.
#
# Any job that runs on `main` can save a cache entry, so the payload is
# untrusted until gpg has decrypted it under the key and verified it.
# Every bank shares the key, so a verified payload could still be another
# bank's: encrypt-token-cache.sh seals the bank's file name inside the
# encrypted, integrity-checked packet, and only this bank's name is taken.
#
# Usage:
#   CACHE_KEY=<32-byte hex> bash .github/scripts/ci/decrypt-token-cache.sh <Bank>
#
# Inputs:
#   $1            — Bank name (OneZero | Pepper | PayBox).
#   $CACHE_KEY    — 32-byte hex symmetric passphrase (secret
#                   TOKEN_CACHE_KEY). When unset OR empty, exits 0
#                   without action (graceful degradation: tests will
#                   walk full OTP flow).
#   /tmp/tokens-handoff/<bank-lower>-token.cache.gpg — the payload.
#
# Output:
#   /tmp/<bank-lower>-token.cache  — plaintext JWT (chmod 0600).
#
# Exit codes:
#   0  success or graceful skip (no cache, no key, etc.)
#   1  decryption failed (bad key; tampered, forged or another bank's
#      ciphertext) — surface so operators rotate TOKEN_CACHE_KEY or
#      invalidate the cache.

set -euo pipefail

BANK_TITLE="${1:?usage: decrypt-token-cache.sh <Bank>}"
BANK_LOWER=$(printf '%s' "$BANK_TITLE" | tr '[:upper:]' '[:lower:]')
ENC_FILE="/tmp/tokens-handoff/${BANK_LOWER}-token.cache.gpg"
PLAIN_FILE="/tmp/${BANK_LOWER}-token.cache"
# The file name encrypt-token-cache.sh seals into this bank's payloads.
SEALED_NAME="${BANK_LOWER}-token.cache"
# A token is a few KB. The cap stops a compressed packet from inflating
# into a plaintext that fills the disk.
MAX_PLAIN_BYTES=65536

if [ ! -f "$ENC_FILE" ]; then
  echo "::notice title=TokenCache::no cached token for ${BANK_TITLE} (cold start)"
  exit 0
fi

if [ -z "${CACHE_KEY:-}" ]; then
  echo "::warning title=TokenCache::TOKEN_CACHE_KEY not set — skipping decrypt for ${BANK_TITLE} (cold path will run)"
  exit 0
fi

# GPG symmetric decrypt with the passphrase piped via fd 3 (keeps it
# off the process arg list, off the env table of subprocesses).
# A zero exit is not enough: gpg also "decrypts" a message that was never
# encrypted (a bare or compressed literal packet) and writes its content.
# Only ciphertext that decrypted under the key and passed its integrity
# check reports both DECRYPTION_OKAY and GOODMDC. Its PLAINTEXT line names
# the sealed file, which must be this bank's.
decrypt_authenticated() {
  local status name
  status=$(gpg --batch --quiet --yes --pinentry-mode loopback \
    --passphrase-fd 3 --status-fd 1 --max-output "$MAX_PLAIN_BYTES" \
    --output "$PLAIN_FILE" \
    --decrypt "$ENC_FILE" 3<<<"$CACHE_KEY") || return 1
  name=$(sed -n 's/^\[GNUPG:\] PLAINTEXT [^ ]* [^ ]* //p' <<<"$status")
  grep -q '^\[GNUPG:\] DECRYPTION_OKAY' <<<"$status" &&
    grep -q '^\[GNUPG:\] GOODMDC' <<<"$status" &&
    [ "$name" = "$SEALED_NAME" ]
}

if ! decrypt_authenticated; then
  echo "::error title=TokenCache::decrypt failed for ${BANK_TITLE} — TOKEN_CACHE_KEY mismatch, or the cached ciphertext was tampered with, forged or made for another bank. Rotate the key and clear the cache."
  rm -f "$PLAIN_FILE"
  exit 1
fi

chmod 600 "$PLAIN_FILE"
TOKEN_LEN=$(wc -c <"$PLAIN_FILE" | tr -d ' ')
echo "::notice title=TokenCache::decrypted ${BANK_TITLE} (token length=${TOKEN_LEN})"
