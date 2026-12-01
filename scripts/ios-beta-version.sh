#!/usr/bin/env bash
# For a push to beta (.github/workflows/ios-build.yml). Every release goes to
# Android, iPhone and the web together (docs/RELEASE.md), and Play takes each
# versionCode once, so the iPhone build goes to TestFlight only when the push
# raises versionCode in android/app/build.gradle. Otherwise it's a check
# build: this writes UPLOAD=false to $GITHUB_ENV.
#
# BEFORE: the commit beta pointed to before the push (all zeros when the push
# created beta). Run from the repository's root, after actions/checkout.

code() { sed -n 's/^[[:space:]]*versionCode[[:space:]]*\([0-9][0-9]*\).*/\1/p' | head -1; }
check_build() { echo "UPLOAD=false" >> "$GITHUB_ENV"; echo "::notice::$1"; }

now=$(code < android/app/build.gradle)
if [ -z "$now" ]; then
  echo "::error::versionCode not found in android/app/build.gradle"
  exit 1
fi
if [[ -z "$BEFORE" || "$BEFORE" =~ ^0+$ ]]; then
  check_build "beta is new, so this is a check build. The next push to beta that raises versionCode (now $now) goes to TestFlight."
  exit 0
fi
if ! git fetch -q --depth=1 origin "$BEFORE" 2>/dev/null; then
  check_build "beta's previous commit can't be read, so this is a check build. If versionCode $now is new, run the workflow by hand from beta with Upload ticked."
  exit 0
fi
was=$(git show FETCH_HEAD:android/app/build.gradle | code)
if [ -n "$was" ] && [ "$now" -gt "$was" ]; then
  echo "versionCode $was -> $now: this build goes to TestFlight."
else
  check_build "versionCode is still $now, so this is a check build. Raise it in android/app/build.gradle to ship to TestFlight, with Android's build to Play."
fi
