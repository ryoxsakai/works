// Occurrence-only notes are independent from the class/student record and survive
// a switch of selected student while the network request is in flight.
const fields = [["confirmation_test","確認テスト"],["homework","宿題"],["lesson_memo","授業メモ"]];
const controls = row => [...row.querySelectorAll("[data-occurrence-field]")];
export function occurrenceMarkup(data, target, esc, supplemental = false) {
  if (!data || !/^[a-f0-9]{64}$/.test(data.context) || !Number.isSafeInteger(data.revision) ||
      data.revision < 0 || fields.some(([key]) => typeof data[key] !== "string")) return "";
  const fieldMarkup = fields.map(([key,label]) =>
    `<textarea rows="1" data-occurrence-field="${key}" aria-label="${supplemental ? "予定単位の" : ""}${label}">${esc(data[key])}</textarea>`);
  const hooks = ` data-occurrence="${data.context}" data-occurrence-target="${esc(JSON.stringify(target))}" data-occurrence-revision="${data.revision}"`;
  const status = '<small data-occurrence-status role="status"></small>';
  return {hooks, fieldMarkup, status};
}
export function bindOccurrenceFields(root, write) {
  const active = new Map(), retained = new Map(), accepted = new Map();
  const rendered = context => [...root.querySelectorAll("tr[data-occurrence]")].filter(row => row.dataset.occurrence === context);
  const values = row => Object.fromEntries(controls(row).map(field => [field.dataset.occurrenceField,field.value]));
  function status(row,value) { row.querySelector("[data-occurrence-status]").textContent = value; }
  function restore() {
    for (const row of root.querySelectorAll("tr[data-occurrence]")) {
      const last = accepted.get(row.dataset.occurrence);
      if(last && Number(row.dataset.occurrenceRevision)<last.revision) paint(row,last);
      const cached = retained.get(row.dataset.occurrence);
      if (!cached) continue;
      controls(row).forEach(field => {
        field.value = cached.values[field.dataset.occurrenceField];
        field.disabled = active.has(row.dataset.occurrence);
      });
      if (Number(row.dataset.occurrenceRevision) !== cached.revision) {
        const loaded = JSON.parse(row.dataset.occurrenceInitial);
        if (Object.keys(loaded).every(key=> loaded[key] === cached.values[key])) {
          retained.delete(row.dataset.occurrence);
          status(row,"保存済み");
          continue;
        }
        cached.conflict = true;
      }
      status(row, active.has(row.dataset.occurrence) ? "保存中…" : cached.error || "未保存の入力を保持しています");
    }
  }
  function paint(row,snapshot) {
    row.dataset.occurrenceRevision = String(snapshot.revision);
    const content=Object.fromEntries(fields.map(([key])=>[key,snapshot[key]]));
    row.dataset.occurrenceInitial = JSON.stringify(content);
    controls(row).forEach(field=> { field.value = content[field.dataset.occurrenceField]; });
    status(row,"保存済み");
  }
  async function save(row) {
    const context = row.dataset.occurrence, pending = retained.get(context);
    if (!pending || pending.conflict || active.has(context)) return;
    const target = JSON.parse(row.dataset.occurrenceTarget);
    active.set(context,pending);
    restore();
    try {
      const response = await write({target,context,revision:pending.revision,values:pending.values});
      if (response.context !== context || response.revision !== pending.revision+1 ||
          Object.keys(pending.values).some(key=> response[key] !== pending.values[key])) throw new Error("保存結果を確認できませんでした");
      retained.delete(context);
      accepted.set(context,response);
      rendered(context).forEach(current=>paint(current,response));
    } catch (error) {
      pending.conflict = error.status === 409;
      pending.error = pending.conflict
        ? "予定または保存済みの内容が変わりました。入力はこの画面に保持しています。"
        : "保存を確認できませんでした。入力は保持しています。";
    } finally {
      active.delete(context);
      rendered(context).forEach(current=> controls(current).forEach(field => { field.disabled = false; }));
      restore();
    }
  }
  function onInput(event) {
    if (!event.target.matches("[data-occurrence-field]")) return;
    const row = event.target.closest("tr[data-occurrence]"), context = row.dataset.occurrence;
    if (active.has(context)) return;
    const previous = retained.get(context);
    retained.set(context,{...previous,revision:previous?.revision??Number(row.dataset.occurrenceRevision),values:values(row)});
  }
  root.addEventListener("input", onInput);
  root.addEventListener("change",event => {
    if (!event.target.matches("[data-occurrence-field]")) return;
    onInput(event);
    void save(event.target.closest("tr[data-occurrence]"));
  });
  window.addEventListener("beforeunload",event=>{
    if (retained.size) { event.preventDefault(); event.returnValue = ""; }
  });
  return {restore, hasEdits:()=>retained.size>0};
}
