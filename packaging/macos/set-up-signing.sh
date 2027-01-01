#!/bin/sh
# Sets up the main channel's stable self-signed Mac signing in one run that
# asks nothing (docs/plan/60-auto-update.md §3, D684). Run it once, on a Mac
# where the GitHub CLI is signed in to an account that administers the
# repository:
#
#   sh packaging/macos/set-up-signing.sh
#
# 1. Makes the identity with make-self-signed-identity.sh, in
#    ~/lockdown-signing, under a random password.
# 2. Keeps that password in the login keychain, as "Lockdown signing
#    identity". It is never printed, and never on a command line.
# 3. Adds the two GitHub secrets release.yml signs with.
#
# Nothing repeats on this Mac afterwards: GitHub signs every build, and the
# certificate lasts 10 years. Running it again does nothing once both
# secrets exist; after a run that stopped part way, it carries on with the
# same identity.
#
# For the check in packaging/update/keychain-check.sh only:
# LOCKDOWN_SIGNING_DIR moves the folder.
set -eu

repo=snds/lockdown
out=${LOCKDOWN_SIGNING_DIR:-"$HOME/lockdown-signing"}
service="Lockdown signing identity"
account=$repo
here=$(cd "$(dirname "$0")" && pwd)
p12="$out/lockdown-self-signed.p12"
openssl=/usr/bin/openssl
# A background run may not have Homebrew's folders on its path.
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export PATH
umask 077

stop() { echo "set-up-signing: $*" >&2; exit 1; }
secrets() { gh api "repos/$repo/actions/secrets?per_page=100" --jq '.secrets[].name'; }
both() {
  echo "$1" | grep -qx MACOS_SELFSIGNED_CERTIFICATE &&
    echo "$1" | grep -qx MACOS_SELFSIGNED_CERTIFICATE_PASSWORD
}
stored_password() { security find-generic-password -s "$service" -a "$account" -w 2>/dev/null; }

command -v gh >/dev/null || stop "the GitHub CLI (gh) isn't installed"
# Asked before anything is made: this needs the same access as adding one.
have=$(secrets) || stop "the GitHub CLI can't manage secrets on $repo; sign it in with: gh auth login"
if both "$have"; then
  echo "Already set up: both signing secrets are on $repo. Nothing to do."
  exit 0
fi

if [ -e "$p12" ]; then
  LOCKDOWN_IDENTITY_PASSWORD=$(stored_password) \
    || stop "$p12 exists, but its password isn't in the login keychain; move $out away to start again"
else
  LOCKDOWN_IDENTITY_PASSWORD=$("$openssl" rand -hex 32)
  export LOCKDOWN_IDENTITY_PASSWORD
  # Made in a folder of its own and moved once whole, so a run that stops
  # part way never leaves half an identity behind.
  mkdir -p "$out"
  new=$(mktemp -d "$out/new.XXXXXX")
  trap 'rm -rf "$new"' EXIT
  sh "$here/make-self-signed-identity.sh" "$new" >"$new/log" 2>&1 \
    || { cat "$new/log" >&2; stop "the identity couldn't be made"; }
  # Given on standard input: an argument would show in the process list.
  printf 'add-generic-password -U -s "%s" -a "%s" -w "%s"\n' \
    "$service" "$account" "$LOCKDOWN_IDENTITY_PASSWORD" | security -i >/dev/null 2>&1 || true
  [ "$(stored_password)" = "$LOCKDOWN_IDENTITY_PASSWORD" ] \
    || stop "the login keychain didn't keep the password (is it locked?)"
  mv "$new/lockdown-self-signed.crt" "$new/lockdown-self-signed.p12.b64" "$out/"
  # The .p12 last: it is what says the identity is whole.
  mv "$new/lockdown-self-signed.p12" "$p12"
fi
export LOCKDOWN_IDENTITY_PASSWORD
"$openssl" pkcs12 -in "$p12" -passin env:LOCKDOWN_IDENTITY_PASSWORD -nokeys >/dev/null 2>&1 \
  || stop "the password in the login keychain doesn't open $p12"

# The certificate last: release.yml signs with the identity as soon as that
# secret exists, so the password must already be there.
printf '%s' "$LOCKDOWN_IDENTITY_PASSWORD" | gh secret set MACOS_SELFSIGNED_CERTIFICATE_PASSWORD --repo "$repo"
gh secret set MACOS_SELFSIGNED_CERTIFICATE --repo "$repo" <"$p12.b64"
have=$(secrets)
both "$have" || stop "GitHub doesn't list both secrets; run this again"

echo "Signing is set up. From the next merge, GitHub signs every Mac build with this certificate:"
"$openssl" x509 -noout -fingerprint -sha1 -in "$out/lockdown-self-signed.crt"
echo "The identity is in $out and its password is in the login keychain. Nothing more to run."
