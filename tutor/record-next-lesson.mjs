// The day-view forecast is display-only. Do not scroll again during background
// updates or while the user is working on a different card.
export function nextRecordLesson(cards, now = Date.now()) {
  let next = null;
  for (const card of cards) {
    if (card.completed || !Number.isFinite(card.start) || card.start < now) continue;
    if (!next || card.start < next.start) next = card;
  }
  return next;
}

export function attachRecordNextLesson(root, { today, reveal, isActive }) {
  let date = "", candidates = new Map(), pending = true, highlighted = null;

  function refresh() {
    const cards = [...root.querySelectorAll("[data-card-key]")].flatMap((row) => {
      const start = candidates.get(row.dataset.cardKey);
      return Number.isFinite(start) ? [{ row, start, completed: row.dataset.completed === "1" }] : [];
    });
    const next = date === today() ? nextRecordLesson(cards)?.row : null;
    if (highlighted !== next) {
      highlighted?.classList.remove("is-next-record-lesson");
      highlighted?.removeAttribute("aria-current");
      next?.classList.add("is-next-record-lesson");
      next?.setAttribute("aria-current", "true");
      highlighted = next || null;
    }
    if (!pending || !root.getClientRects().length || !isActive() || root.getAttribute("aria-busy") === "true") return;
    const active = root.ownerDocument.activeElement;
    if (root.contains(active)) return;
    pending = false;
    if (next) reveal(next);
  }

  return {
    setCards(day, entries, { linked = false } = {}) {
      if (day !== date) pending = true;
      date = day;
      candidates = new Map(entries);
      if (linked) pending = false;
    },
    opened() { pending = true; },
    refresh,
  };
}
