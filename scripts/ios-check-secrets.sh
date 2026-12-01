#!/usr/bin/env bash
# Checks the seven repository secrets the iOS upload needs (docs/IOS.md),
# by their GitHub names, before anything is built, so every missing or
# mistyped one shows in a single run. The workflow passes them in as
# environment variables of the same names (empty when a secret isn't set).
# Never prints a value. Exits 1 with one ::error:: line per problem.
#
# Runs with the macOS runner's bash; written for bash 3.2 as well.

problems=()
trimmed() { printf '%s' "$1" | tr -d '[:space:]'; }
# First byte of a base64 secret once decoded: DER files (.p12, a signed
# .mobileprovision) start with 30.
first_byte() { trimmed "$1" | base64 --decode 2>/dev/null | od -An -tx1 -N1 | tr -d ' \n'; }

for s in APPLE_TEAM_ID ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8 IOS_DIST_P12 IOS_DIST_P12_PASSWORD IOS_APPSTORE_PROFILE; do
  [ -n "${!s}" ] || problems+=("$s is missing")
done

id10='^[A-Z0-9]{10}$'
uuid='^[0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}$'
if [ -n "$APPLE_TEAM_ID" ] && ! [[ $(trimmed "$APPLE_TEAM_ID") =~ $id10 ]]; then
  problems+=("APPLE_TEAM_ID isn't a Team ID (10 capital letters and digits, under Membership details)")
fi
if [ -n "$ASC_KEY_ID" ] && ! [[ $(trimmed "$ASC_KEY_ID") =~ $id10 ]]; then
  problems+=("ASC_KEY_ID isn't a Key ID (10 capital letters and digits, as in the AuthKey_….p8 file name)")
fi
if [ -n "$ASC_ISSUER_ID" ] && ! [[ $(trimmed "$ASC_ISSUER_ID") =~ $uuid ]]; then
  problems+=("ASC_ISSUER_ID isn't an Issuer ID (8-4-4-4-12 letters and digits, above the keys list)")
fi
if [ -n "$ASC_KEY_P8" ] && ! printf '%s' "$ASC_KEY_P8" | grep -q 'BEGIN PRIVATE KEY' \
   && ! trimmed "$ASC_KEY_P8" | base64 --decode 2>/dev/null | grep -q 'BEGIN PRIVATE KEY'; then
  problems+=("ASC_KEY_P8 isn't the .p8 key's text (it starts with -----BEGIN PRIVATE KEY-----)")
fi
for s in IOS_DIST_P12 IOS_APPSTORE_PROFILE; do
  if [ -n "${!s}" ] && [ "$(first_byte "${!s}")" != "30" ]; then
    problems+=("$s isn't the file as base64 (use its PowerShell line in docs/IOS.md)")
  fi
done

if [ ${#problems[@]} -gt 0 ]; then
  for p in "${problems[@]}"; do echo "::error::$p"; done
  echo "Secrets go under Settings → Secrets and variables → Actions → Secrets → Repository secrets, named exactly as above (docs/IOS.md). An environment secret or a variable isn't read."
  exit 1
fi
echo "All seven secrets are set."
