#!/bin/sh
# Copy the shared Firefox source into the Chrome package.
# Chrome-only files (manifest, service-worker) are left alone.

set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FF="$ROOT/outputs/cuims-clear-firefox"
CH="$ROOT/outputs/cuims-clear-chrome"

if [ ! -f "$FF/captcha-solver.js" ] || [ ! -f "$CH/manifest.json" ]; then
  echo "Expected $FF and $CH to already exist." >&2
  exit 1
fi

# content.js needs the glyphs and solver before it; the service worker loads
# the solver and the attendance scripts.
if ! grep -q '"captcha-solver.js"' "$CH/manifest.json" \
  || ! grep -q 'captcha-solver.js' "$CH/service-worker.js" \
  || ! grep -q 'attendance-bg.js' "$CH/service-worker.js" \
  || ! grep -q 'update-bg.js' "$CH/service-worker.js" \
  || ! grep -q 'celebrate-bg.js' "$CH/service-worker.js"; then
  echo "Chrome manifest or service-worker.js is missing a shared script." >&2
  exit 1
fi

for f in captcha-glyphs.js captcha-solver.js content.js popup.html popup.js popup-updates.js popup-themes.js phone-pack.js phone-qr.js popup-phone.js popup.css \
  attendance-parse.js academic-calendar.js attendance-model.js attendance-client.js attendance-daemon.js attendance-view.js attendance-bg.js keep-awake.js \
  lms-model.js lms.js lms.css lms-launch.js lms-boot.js lms-open.js lms-open-wrap.js themes.js theme-boot.js theme-bg.js cuims-theme.js \
  cuims-tidy.js cuims-tidy.css marks-model.js marks-view.js gpa-view.js result-view.js duty-leave.js medical-leave.js lecture-plan.js my-courses.js notices.js insights-model.js insights-view.js deadlines-model.js deadlines-view.js deadlines-bg.js deadlines-tab.js rate-nudge.js forecast-model.js forecast-view.js \
  update-check.js update-bg.js badge-bg.js update-bar.js \
  ledger.js proxy-run.js celebrate.js celebrate.css celebrate-bg.js calendar-export.js wrapped.js founders.css founders-cuims.css founders-lms.css chalk.css chalk-cuims.css chalk-lms.css alpine.css alpine-cuims.css alpine-lms.css nutcracker.css nutcracker-cuims.css nutcracker-lms.css; do
  cp "$FF/$f" "$CH/$f"
done

mkdir -p "$CH/fonts"
cp "$FF/fonts/kalam-regular.woff2" "$FF/fonts/kalam-bold.woff2" "$FF/fonts/OFL-Kalam.txt" "$CH/fonts/"

mkdir -p "$CH/icons"
cp "$FF/icons/icon.svg" "$CH/icons/icon.svg"

echo "Synced Firefox source into $CH"
