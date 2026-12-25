#!/bin/sh
# Builds the store zips for both browsers into outputs/dist + SHA256SUMS.txt.
# Syncs the shared source into Chrome, checks parity, runs unit tests unless
# SKIP_TESTS=1 (used after CI's full verify gate), zips both packages, and
# verifies each zip is clean.
#   sh scripts/package.sh            unit tests + zips
#   BROWSERS=1 sh scripts/package.sh also the real-browser solver run
#   SKIP_TESTS=1 sh scripts/package.sh build zips only (after verify already passed)

set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

sh scripts/sync-chrome-build.sh
node scripts/check-sync.mjs

if [ -z "$SKIP_TESTS" ]; then
  npm test --silent >/dev/null || { echo "Unit tests failed; run npm test." >&2; exit 1; }
fi
if [ -n "$BROWSERS" ]; then
  (cd work/e2e && node solver-browsers.mjs) || { echo "Browser solver run failed." >&2; exit 1; }
fi

version() { node -p "require('./outputs/cuims-clear-$1/manifest.json').version"; }
FF_VERSION="$(version firefox)"
CH_VERSION="$(version chrome)"
if [ "$FF_VERSION" != "$CH_VERSION" ]; then
  echo "Version mismatch: firefox $FF_VERSION, chrome $CH_VERSION" >&2
  exit 1
fi

mkdir -p outputs/dist
for build in chrome firefox; do
  out="$ROOT/outputs/dist/cuims-clear-$build-$FF_VERSION.zip"
  rm -f "$out"
  # amo-metadata.json is for the AMO upload form, not the package.
  (cd "outputs/cuims-clear-$build" && zip -qrX "$out" . -x ".*" -x "*/.*" -x "amo-metadata.json")
  # Sanity-check zip contents: manifest present, no stray metadata or dotfiles.
  if ! unzip -Z1 "$out" | grep -qx "manifest.json"; then
    echo "Broken zip (missing manifest.json): $out" >&2
    exit 1
  fi
  if unzip -Z1 "$out" | grep -qE '(^|/)\.|^amo-metadata\.json$'; then
    echo "Zip contains unwanted metadata/dotfiles: $out" >&2
    exit 1
  fi
  echo "$out ($(du -h "$out" | cut -f1 | tr -d ' '))"
done

(
  cd outputs/dist
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "cuims-clear-chrome-$FF_VERSION.zip" "cuims-clear-firefox-$FF_VERSION.zip" > SHA256SUMS.txt
  else
    shasum -a 256 "cuims-clear-chrome-$FF_VERSION.zip" "cuims-clear-firefox-$FF_VERSION.zip" > SHA256SUMS.txt
  fi
)
cat outputs/dist/SHA256SUMS.txt
