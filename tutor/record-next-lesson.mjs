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

export function recordDayProgress(cards, now = Date.now()) {
  const total = cards.length;
  const done = cards.filter(({ completed, start, end }) =>
    completed || (Number.isFinite(end) && end > start && end <= now)).length;
  return { done, total, next: nextRecordLesson(cards, now) };
}

export function attachRecordNextLesson(root, { today, reveal, isActive, summary, formatStart }) {
  let date = "", candidates = new Map(), pending = true, highlighted = null;

  const meter = summary?.querySelector("[role=progressbar]");
  const nextLabel = summary?.querySelector("[data-record-progress-next]");
  const doneLabel = summary?.querySelector("[data-record-progress-done]");
  const totalLabel = summary?.querySelector("[data-record-progress-total]");
  let badge = null;

  function updateSummary({ done, total, next }) {
    if (!summary) return;
    summary.hidden = !total;
    if (!total) return;
    meter.setAttribute("aria-valuemin", "0");
    meter.setAttribute("aria-valuemax", String(total));
    meter.setAttribute("aria-valuenow", String(done));
    meter.setAttribute("aria-valuetext", `${total}件中${done}件終了`);
    meter.firstElementChild.style.width = `${Math.round(done * 100 / total)}%`;
    doneLabel.textContent = String(done);
    totalLabel.textContent = `/ ${total}件 終了`;
    nextLabel.hidden = !next;
    nextLabel.textContent = next ? `次の授業 ${formatStart(next.start)} ${next.label}` : "";
  }

  function refresh() {
    const cards = [...root.querySelectorAll("[data-card-key]")].flatMap((row) => {
      const lesson = candidates.get(row.dataset.cardKey);
      if (!Number.isFinite(lesson?.start)) return [];
      const completed = row.hasAttribute("data-completed") ? row.dataset.completed === "1" : lesson.completed;
      return [{ ...lesson, row, completed }];
    });
    const progress = recordDayProgress(date === today() ? cards : []);
    updateSummary(progress);
    const next = progress.next?.row ?? null;
    if (highlighted !== next) {
      highlighted?.classList.remove("is-next-record-lesson");
      highlighted?.removeAttribute("aria-current");
      next?.classList.add("is-next-record-lesson");
      next?.setAttribute("aria-current", "true");
      badge?.remove();
      if (next) {
        badge = root.ownerDocument.createElement("span");
        badge.className = "lesson-next-badge";
        badge.textContent = "次回";
        (next.querySelector(".record-card-meta") || next.firstElementChild)?.append(badge);
      }
      highlighted = next;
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
