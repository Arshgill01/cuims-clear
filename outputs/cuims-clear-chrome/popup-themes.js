// The popup's theme picker (themes.js draws and saves the themes). Loads
// before popup.js, which applies the saved theme and says who is a founder.

const themeGroups = document.querySelector("#theme-groups");
let currentTheme = CuimsThemes.mirrored();

const THEME_GROUPS = [
  ["founders", "Founding 100"],
  ["fresh", "New"],
  ["light", "Light"],
  ["dark", "Dark"],
];

// Whether this browser had CUIMS Clear before 1.0 (celebrate-bg.js decides).
let isFounder = false;

// Each card previews its theme with that theme's own colours.
function themeCard(entry) {
  const t = CuimsThemes.tokens(entry.id);
  const vars = {
    "--p-canvas": t.canvas, "--p-surface": t.surface, "--p-ink": t.ink, "--p-line": t.line, "--p-accent": t.accent,
    "--p-good": t.good, "--p-track": t.track, "--p-brand-bg": t.brandBg, "--p-brand-ink": t.brandInk,
  };
  const style = Object.entries(vars).map(([name, value]) => `${name}:${value}`).join(";");
  const dots = [t.goodInk, t.warnInk, t.badInk].map((color) => `<span style="background:${color}"></span>`).join("");
  const checked = entry.id === currentTheme;
  const name = CuimsAttendance.escapeHtml(entry.name);
  const locked = entry.founders && !isFounder;
  const title = locked ? "For everyone who had CUIMS Clear before 1.0" : name;
  return `<li role="none"><button type="button" class="theme-card${locked ? " is-locked" : ""}" role="radio" data-theme-id="${entry.id}"${entry.signature ? ` data-signature="${entry.signature}"` : ""} aria-checked="${checked}"${locked ? ' aria-disabled="true"' : ""} tabindex="${checked ? 0 : -1}" title="${title}" style="${style}">
    <span class="theme-preview" aria-hidden="true">
      <span class="theme-preview-top"><span class="theme-preview-mark">//</span><span class="theme-preview-accent"></span></span>
      <span class="theme-preview-card"><span class="theme-preview-line"></span><span class="theme-preview-meter"><span></span></span><span class="theme-preview-dots">${dots}</span></span>
      <span class="theme-check">✓</span>
    </span>
    <span class="theme-name">${name}</span>
  </button></li>`;
}

function renderThemes() {
  themeGroups.setAttribute("role", "radiogroup");
  themeGroups.setAttribute("aria-label", "Theme");
  // Founders see their theme first; everyone else, last. What is new comes
  // next, ahead of the long lists.
  const groups = isFounder ? THEME_GROUPS : [...THEME_GROUPS.slice(1), THEME_GROUPS[0]];
  themeGroups.innerHTML = groups.map(([scheme, label]) => {
    const entries = CuimsThemes.list.filter((entry) => (scheme === "founders" ? entry.founders : scheme === "fresh" ? entry.fresh : !entry.founders && !entry.fresh && entry.scheme === scheme));
    if (!entries.length) return "";
    const meta = scheme === "founders" ? (isFounder ? "yours" : "founders only") : scheme === "fresh" ? "this exam season" : entries.length;
    return `<section class="theme-group${scheme === "founders" ? " is-founders" : ""}" role="none">
      <div class="section-head"><h2 class="section-label">${label}</h2><span class="section-meta">${meta}</span></div>
      <ul class="theme-grid" role="none">${entries.map(themeCard).join("")}</ul>
    </section>`;
  }).join("");
  // An unknown stored id still leaves one card reachable by Tab.
  const cards = themeCards();
  if (cards.length && !cards.some((card) => card.tabIndex === 0)) cards[0].tabIndex = 0;
}

function themeCards() {
  return [...themeGroups.querySelectorAll("[data-theme-id]")];
}

function useTheme(id) {
  currentTheme = CuimsThemes.valid(id);
  CuimsThemes.applyToPopup(document.documentElement, currentTheme);
  club.repaint();
  if (views.theme.hidden) return;
  for (const card of themeCards()) {
    const on = card.dataset.themeId === currentTheme;
    card.setAttribute("aria-checked", String(on));
    card.tabIndex = on ? 0 : -1;
  }
}

themeGroups.addEventListener("click", (event) => {
  const card = event.target.closest("[data-theme-id]");
  if (!card) return;
  if (card.getAttribute("aria-disabled") === "true") {
    showStatus("Founding 100 is for students who had CUIMS Clear before 1.0.");
    return;
  }
  useTheme(card.dataset.themeId);
  CuimsThemes.save(currentTheme);
});

// The card in the next row up or down that sits closest to this one, so the
// arrows follow the grid even where the Light and Dark groups meet.
function cardInRow(cards, from, direction) {
  const box = from.getBoundingClientRect();
  const middle = box.left + box.width / 2;
  const rows = cards
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box: other }) => (direction > 0 ? other.top >= box.bottom - 1 : other.bottom <= box.top + 1));
  if (!rows.length) return null;
  const top = direction > 0 ? Math.min(...rows.map((row) => row.box.top)) : Math.max(...rows.map((row) => row.box.top));
  return rows
    .filter((row) => Math.abs(row.box.top - top) < 2)
    .sort((a, b) => Math.abs(a.box.left + a.box.width / 2 - middle) - Math.abs(b.box.left + b.box.width / 2 - middle))[0].card;
}

// Arrow keys move through the cards like a radio group; selection follows.
themeGroups.addEventListener("keydown", (event) => {
  const cards = themeCards().filter((card) => card.getAttribute("aria-disabled") !== "true");
  const index = cards.indexOf(document.activeElement);
  if (index < 0) return;
  let next = null;
  if (event.key === "ArrowRight") next = cards[Math.min(cards.length - 1, index + 1)];
  else if (event.key === "ArrowLeft") next = cards[Math.max(0, index - 1)];
  else if (event.key === "ArrowDown" || event.key === "ArrowUp") next = cardInRow(cards, cards[index], event.key === "ArrowDown" ? 1 : -1);
  else if (event.key === "Home") next = cards[0];
  else if (event.key === "End") next = cards[cards.length - 1];
  else return;
  event.preventDefault();
  if (!next || next === cards[index]) return;
  next.focus();
  next.scrollIntoView?.({ block: "nearest" });
  next.click();
});
