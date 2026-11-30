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
export function bindOccurrenceFields(root, write, readLatest) {
  const active = new Map(), retained = new Map(), accepted = new Map();
  const rendered = context => [...root.querySelectorAll("tr[data-occurrence]")].filter(row => row.dataset.occurrence === context);
  const values = row => Object.fromEntries(controls(row).map(field => [field.dataset.occurrenceField,field.value]));
  function status(row,value) { row.querySelector("[data-occurrence-status]").textContent = value; }
  const tray = document.createElement("details");
  tray.hidden = true;
  tray.className = "no-print occurrence-recovery-tray";
  const trayLabel = document.createElement("summary");
  trayLabel.textContent = "別の予定に残っている未保存入力を確認";
  tray.append(trayLabel);
  root.closest("table").before(tray);
  function button(label, handler) {
    const result = document.createElement("button");
    result.type = "button";
    result.textContent = label;
    result.className = "btn-secondary";
    result.style.minHeight = "44px";
    result.addEventListener("click",handler);
    return result;
  }
  function review(context, pending, row) {
    const dialog = document.createElement("dialog");
    dialog.className = "app-modal occurrence-recovery";
    dialog.setAttribute("aria-label","予定単位の未保存入力");
    const heading = document.createElement("h2");
    heading.textContent = "予定単位の未保存入力";
    const target = document.createElement("p");
    target.textContent = `${pending.target.title} / ${pending.target.start}`;
    const copy = document.createElement("textarea");
    copy.readOnly = true;
    copy.rows = 5;
    copy.setAttribute("aria-label","保持した入力（コピー用）");
    const details = list => fields.map(([key,label])=>`${label}：${list[key]}`).join("\n");
    copy.value = details(pending.values);
    const status = document.createElement("p");
    status.setAttribute("role","status");
    status.textContent = "入力は保存せず保持しています。この欄からコピーできます。";
    const latest = document.createElement("pre"), merged = document.createElement("pre");
    for (const pre of [latest,merged]) { pre.style.whiteSpace="pre-wrap"; pre.style.overflowWrap="anywhere"; pre.hidden=true; }
    const apply = button("確認した内容で保存", () => {
      const live = rendered(context).find(item=>item===row);
      if (!live || retained.get(context)!==pending || !reviewed ||
          live.dataset.occurrenceTarget !== reviewed.observation || active.has(context)) return;
      pending.revision=reviewed.latest.revision;
      pending.conflict=false;
      pending.error="";
      pending.values=reviewed.values;
      pending.base=Object.fromEntries(fields.map(([key])=>[key,reviewed.latest[key]]));
      dialog.close();
      void save(live,true);
    });
    apply.hidden=true;
    let reviewed=null;
    const refresh = button("同じ予定の最新内容と比較", async () => {
      refresh.disabled=true; apply.hidden=true; latest.hidden=true; merged.hidden=true; reviewed=null;
      if (!row || !root.contains(row) || retained.get(context)!==pending) {
        status.textContent="この予定を表示できないため、ここからは保存しません。保持した入力だけコピーできます。";
        return;
      }
      const observation=row.dataset.occurrenceTarget;
      try {
        const snapshot=await readLatest(JSON.parse(observation),context);
        if (!snapshot || !root.contains(row) || row.dataset.occurrenceTarget!==observation || retained.get(context)!==pending) {
          status.textContent="同じ予定・保存先を確認できません。保持した入力だけコピーできます。";
          return;
        }
        const combined=Object.fromEntries(fields.map(([key])=>[key,pending.values[key]===pending.base[key]?snapshot[key]:pending.values[key]]));
        reviewed={latest:snapshot,observation,values:combined};
        latest.textContent="最新の保存内容\n"+details(snapshot);
        merged.textContent="保存する内容（この画面で変更した欄だけ反映）\n"+details(combined);
        latest.hidden=false; merged.hidden=false; apply.hidden=false;
        status.textContent="内容を比較し、こちらの変更を反映してよければ「確認した内容で保存」を押してください。";
      } catch {
        status.textContent="最新内容を取得できませんでした。保持した入力はこの欄からコピーできます。";
      } finally { refresh.disabled=false; }
    });
    dialog.append(heading,target,copy,status);
    if (row) dialog.append(refresh,latest,merged,apply);
    dialog.append(button("閉じる",()=>dialog.close()));
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  }
  function restoresTray() {
    for (const entry of [...tray.children].slice(1)) entry.remove();
    const lost = [...retained].filter(([context,pending])=>pending.conflict&&!rendered(context).length);
    for (const [context,pending] of lost) {
      tray.append(button(`${pending.target.title}の保持入力を表示`,()=>review(context,pending,null)));
    }
    tray.hidden=!lost.length;
  }

  function restore() {
    for (const row of root.querySelectorAll("tr[data-occurrence]")) {
      const last = accepted.get(row.dataset.occurrence);
      if(last && Number(row.dataset.occurrenceRevision)<last.revision) paint(row,last);
      const cached = retained.get(row.dataset.occurrence);
      if (!cached) { row.querySelector("[data-occurrence-review]")?.remove(); continue; }
      controls(row).forEach(field => {
        field.value = cached.values[field.dataset.occurrenceField];
        field.disabled = active.has(row.dataset.occurrence);
      });
      if (Number(row.dataset.occurrenceRevision) !== cached.revision) {
        const loaded = JSON.parse(row.dataset.occurrenceInitial);
        if (Object.keys(loaded).every(key=> loaded[key] === cached.values[key])) {
          retained.delete(row.dataset.occurrence);
          row.querySelector("[data-occurrence-review]")?.remove();
          status(row,"保存済み");
          continue;
        }
        cached.conflict = true;
      }
      status(row, active.has(row.dataset.occurrence) ? "保存中…" : cached.error || "未保存の入力を保持しています");
      controls(row).forEach(field => { field.disabled = active.has(row.dataset.occurrence) || cached.conflict; });
      if (cached.conflict && !row.querySelector("[data-occurrence-review]")) {
        const action=button("保持した入力と最新内容を確認",()=>review(row.dataset.occurrence,retained.get(row.dataset.occurrence),row));
        action.dataset.occurrenceReview="";
        row.querySelector("[data-occurrence-status]").after(action);
      }
      if (!cached.conflict) row.querySelector("[data-occurrence-review]")?.remove();
    }
    restoresTray();
  }
  function paint(row,snapshot) {
    row.dataset.occurrenceRevision = String(snapshot.revision);
    const content=Object.fromEntries(fields.map(([key])=>[key,snapshot[key]]));
    row.dataset.occurrenceInitial = JSON.stringify(content);
    controls(row).forEach(field=> { field.value = content[field.dataset.occurrenceField]; });
    status(row,"保存済み");
  }
  async function save(row, reviewed=false) {
    const context = row.dataset.occurrence, pending = retained.get(context);
    if (!pending || pending.conflict || active.has(context)) return;
    if (reviewed) {
      // Rebase bypasses comparison with the old DOM revision; the server still enforces CAS.
      row.dataset.occurrenceRevision=String(pending.revision);
      row.dataset.occurrenceInitial=JSON.stringify(pending.base);
    }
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
    if (previous?.conflict) return;
    retained.set(context,{...previous,revision:previous?.revision??Number(row.dataset.occurrenceRevision),
      base:previous?.base??JSON.parse(row.dataset.occurrenceInitial),target:JSON.parse(row.dataset.occurrenceTarget),values:values(row)});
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
