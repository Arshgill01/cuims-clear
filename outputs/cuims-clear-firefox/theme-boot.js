// Firefox for Android opens the popup as a whole tab, not a 440×600 frame
// (popup.css fills the screen under this class). Before the first frame too.
if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add("is-mobile");

// Paints the chosen theme before the popup's first frame.
CuimsThemes.applyToPopup(document.documentElement, CuimsThemes.mirrored());
try {
  CuimsThemes.applyMotionToPopup?.(document, CuimsThemes.mirroredMotion?.() !== false);
} catch {}
CuimsThemes.load().then((id) => CuimsThemes.applyToPopup(document.documentElement, id));
try {
  CuimsThemes.loadMotion?.()?.then((on) => CuimsThemes.applyMotionToPopup?.(document, on));
} catch {}
