const PAPER_KEY = "works_student_chart_paper";
const DEFAULT_TITLE = "生徒カルテ";
const PRINT_OUTPUT_ID = "works-student-chart-output";
const SECTION_META = {
  memo: ["メモ", "left"],
  goals: ["目標", "left"],
  schools: ["受験校・志望校", "left"],
  progress: ["授業進行", "right"],
  materials: ["教材・提出物進捗", "right"],
};
const LESSON_COLUMNS = ["回数", "日付", "授業予定", "確認テスト", "宿題", "授業メモ"];
const SCHOOL_COLUMNS = ["方式", "一次試験", "一次発表", "二次試験", "合格発表"];

function element(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== undefined) result.textContent = value;
  return result;
}
const text = (node) => node?.textContent.trim() || "";
const nodes = (root, selector) => [...root.querySelectorAll(selector)];

// Bound both the line count and the characters per unit. A very long field can
// continue on as many physical pages as needed; keep the exact characters in order.
function splitText(value, charLimit = 140, lineLimit = 7) {
  const parts = [];
  let pending = "", count = 0, lines = 1;
  for (const character of String(value)) {
    if (count === charLimit || (character === "\n" && lines === lineLimit)) {
      parts.push(pending); pending = ""; count = 0; lines = 1;
    }
    pending += character;
    count++;
    if (character === "\n") lines++;
  }
  if (pending) parts.push(pending);
  return parts.length ? parts : [""];
}
function line(value, kind = "line") {
  return splitText(value, 460, 16).map(value => ({ kind, value }));
}
function cells(values) {
  const parts = values.map(value => splitText(value, 120, 6));
  return Array.from({ length: Math.max(...parts.map(part => part.length)) }, (_, i) => ({
    kind: "row", values: parts.map(part => part[i] ?? ""),
  }));
}

function lessonCellValue(cell) {
  const editors = nodes(cell, "textarea");
  if (editors.length) return editors.map(field => field.value).filter(Boolean).join("\n");
  const copy = cell.cloneNode(true);
  copy.querySelectorAll("button, a, i, input, .curriculum-print-text").forEach(node => node.remove());
  return text(copy);
}

function extract(chartSource) {
  const chart = [];
  for (const [key, [title, lane]] of Object.entries(SECTION_META)) {
    const root = chartSource.querySelector(`[data-section-body="${key}"]`);
    if (!root || root.closest(".no-print")) continue;
    let blocks;
    if (key === "memo") {
      blocks = line(root.querySelector("#student-memo")?.value || "メモはありません。");
    } else if (key === "goals") {
      blocks = nodes(root, ".goals-column").flatMap(column => [
        ...line(text(column.querySelector("h4")), "label"),
        ...nodes(column, "li").flatMap(item => line(
          item.matches(".goal-item") ? `${item.querySelector("input")?.checked ? "✓" : "・"} ${text(item.querySelector(".goal-item-text"))}` : text(item)
        )),
      ]);
    } else if (key === "schools") {
      blocks = nodes(root, ".school-schedule-group").flatMap(group => {
        const name = group.querySelector(".school-name");
        const header = line([
          text(name?.querySelector(".school-rank")), text(name?.querySelector("strong")), text(name?.querySelector(".school-type")),
        ].filter(Boolean).join("　"), "school");
        header[0].ordinal = text(name?.querySelector(".school-ordinal"));
        const rows = nodes(group, ".school-schedule-row").flatMap(row => cells([
          text(row.querySelector(".school-program")),
          ...["primary","first_result","secondary","final_result"].map(key => nodes(row, `[data-stage="${key}"] time`).map(text).join(" / ") || "—"),
        ]));
        return [...header, ...(rows.length ? [{ kind: "table-head", values: SCHOOL_COLUMNS }, ...rows] : line(text(group.querySelector(".school-schedule-note"))))];
      });
    } else if (key === "progress") {
      blocks = nodes(root, "#curriculum-tbody > tr").flatMap(row => {
        const tableCells = [...row.cells];
        if (row.matches(".curriculum-term-heading")) return line(text(row), "label");
        if (tableCells.length === 1) return line(lessonCellValue(tableCells[0]));
        return [
          ...cells(tableCells.map(lessonCellValue)).map((block, index) => ({...block, completed: index === 0 && row.dataset.completed === "1"})),
        ];
      });
    } else {
      blocks = nodes(root, ".material-block").flatMap(item => [
        ...line(text(item.querySelector("h4")), "label"),
        ...nodes(item, ".chapter-progress-list li").flatMap(chapter => line(`${chapter.querySelector("input")?.checked ? "✓" : "・"} ${text(chapter.querySelector("span"))}`)),
      ]);
    }
    if (!blocks.length) blocks = line(text(root.querySelector(".hint")) || "登録はありません。");
    chart.push({ key, lane, title, blocks });
  }
  return chart;
}

function blockNode(block) {
  if (block.values) {
    const cellRow = element("div", `student-chart-row${block.kind === "table-head" ? " student-chart-table-head" : ""}`);
    for (const [i, value] of block.values.entries()) {
      cellRow.append(element("span", "", (i === 0 && block.completed ? "✓ " : "") + value));
    }
    return cellRow;
  }
  const line = element("p", `student-chart-${block.kind}`);
  if (block.ordinal) line.append(element("span", "student-chart-ordinal", block.ordinal));
  line.append(element("span", "", block.value));
  return line;
}

function buildPages(preview, paper, chart, header) {
  const sheets = [];
  function ensurePage(index) {
    if (sheets[index]) return sheets[index];
    const frame = element("div", "student-chart-frame");
    const page = element("article", `student-chart-sheet student-chart-${paper.toLowerCase()}`);
    page.setAttribute("aria-label", `プレビュー ${index + 1}ページ目`);
    const head = element("header", "student-chart-header");
    const heading = element("h3", "student-chart-title", header.title);
    heading.dataset.chartHeading = "title";
    const name = element("p", "student-chart-name", header.name);
    name.dataset.chartHeading = "name";
    head.append(heading, name);
    if (header.subtitle) head.append(element("p", "student-chart-meta", header.subtitle));
    const content = element("div", "student-chart-content");
    const columns = paper === "A3"
      ? [element("div", "student-chart-column student-chart-left"), element("div", "student-chart-column student-chart-right")]
      : [element("div", "student-chart-column")];
    content.append(...columns);
    page.append(head, content);
    frame.append(page);
    preview.append(frame);
    return (sheets[index] = { page, frame, columns });
  }
  ensurePage(0);
  const lanes = paper === "A3" ? ["left","right"] : ["all"];
  for (const [lane, name] of lanes.entries()) {
    let index = 0;
    let column = ensurePage(index).columns[lane];
    for (const section of chart.filter(section => name === "all" || section.lane === name)) {
      function startSection(continued = false) {
        const area = element("section", `student-chart-section student-chart-section-${section.key}`);
        area.append(element("h4", "", section.title + (continued ? "（続き）" : "")));
        if (section.key === "progress") area.append(blockNode({ kind: "table-head", values: LESSON_COLUMNS }));
        column.append(area);
        return area;
      }
      let area = startSection(), placed = 0;
      for (const [blockIndex, block] of section.blocks.entries()) {
        // Keep a school/goal/material heading together with its first detail row,
        // and a school table header together with its first actual program.
        const lookAhead = nextIndex => {
          const next = section.blocks[nextIndex];
          return next && (block.kind === "school" ? 2 : (block.kind === "label" || block.kind === "table-head") ? 1 : 0);
        };
        const keep = lookAhead(blockIndex + 1);
        const sample = keep ? section.blocks.slice(blockIndex + 1, blockIndex + 1 + keep).map(blockNode) : [];
        const body = blockNode(block);
        area.append(body, ...sample);
        const overflow = column.scrollHeight > column.clientHeight + 1;
        sample.forEach(node => node.remove());
        if (overflow) {
          body.remove();
          if (!placed) area.remove();
          column = ensurePage(++index).columns[lane];
          area = startSection(placed > 0);
          area.append(body, ...sample);
          const tooTall = column.scrollHeight > column.clientHeight + 1;
          sample.forEach(node => node.remove());
          if (tooTall) throw new Error("内容を用紙に割り付けられませんでした。");
        }
        placed++;
      }
    }
  }
  if (!chart.length) sheets[0].columns[0].append(element("p", "student-chart-line", "印刷に含める項目がありません。"));
  return sheets;
}

export function connectStudentChart({ panel, source, printName, describeContext, onFailure }) {
  const preview = panel.querySelector(".student-chart-preview");
  const notice = panel.querySelector("[data-chart-status]");
  const paper = panel.querySelector("[name=student-chart-paper]");
  const print = panel.querySelector("#print-curriculum");
  const edit = panel.querySelector("[data-chart-edit]");
  const dialog = panel.querySelector("dialog");
  const form = dialog.querySelector("form");
  const overrides = new Map();
  let framePending = 0, context = null, sheets = [], clearStaged, lastHeader = null, editContext = null;
  let dirty = true;

  try { paper.value = localStorage.getItem(PAPER_KEY) === "A3" ? "A3" : "A4"; } catch {}
  const active = () => !panel.closest("[hidden], [inert]") && panel.getClientRects().length > 0;
  const current = () => context ? describeContext(context) : null;
  const clearPreview = value => {
    preview.replaceChildren(); sheets = []; lastHeader = null;
    notice.hidden = false; notice.textContent = value;
    print.disabled = true; edit.disabled = true;
  };
  function fitSheets() {
    const style = getComputedStyle(preview);
    const width = Math.max(0, preview.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    for (const { page, frame } of sheets) {
      const scale = Math.min(1, width / page.offsetWidth);
      frame.style.width = `${page.offsetWidth * scale}px`;
      frame.style.height = `${page.offsetHeight * scale}px`;
      page.style.transform = `scale(${scale})`;
    }
  }
  function render() {
    framePending = 0;
    if (!active()) return;
    const info = current();
    if (!info) {
      clearPreview("生徒・授業を選ぶと、印刷プレビューが表示されます。");
      return;
    }
    const saved = overrides.get(info.key) || {};
    lastHeader = { title: saved.title || DEFAULT_TITLE, name: saved.name || info.name, subtitle: info.subtitle };
    preview.replaceChildren();
    try {
      const chart = extract(source);
      sheets = buildPages(preview, paper.value, chart, lastHeader);
      fitSheets();
      notice.hidden = true;
      print.disabled = !chart.length;
      edit.disabled = false;
      dirty = false;
    } catch (err) {
      clearPreview("用紙を割り付けられませんでした。内容を確認してください。");
      onFailure?.(err);
    }
  }
  function update() {
    dirty = true;
    if (!framePending && active()) framePending = requestAnimationFrame(render);
  }
  function reset() {
    context = null;
    dirty = true;
    if (framePending) cancelAnimationFrame(framePending);
    framePending = 0;
    clearStaged?.();
    editContext = null;
    if (dialog.open) dialog.close();
    clearPreview("生徒・授業を選ぶと、印刷プレビューが表示されます。");
  }
  function setContext(value) {
    context = value;
    update();
  }
  function openEdit(target = "title") {
    const info = current();
    if (!info || !lastHeader || dialog.open) return;
    editContext = context;
    form.elements.title.value = lastHeader.title;
    form.elements.name.value = lastHeader.name;
    dialog.showModal();
    form.elements[target === "name" ? "name" : "title"].focus();
    form.elements[target === "name" ? "name" : "title"].select();
  }
  edit.addEventListener("click", () => openEdit());
  preview.addEventListener("dblclick", e => {
    const target = e.target.closest("[data-chart-heading]");
    if (target) openEdit(target.dataset.chartHeading);
  });
  dialog.querySelector("[data-chart-cancel]").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", e => {
    e.preventDefault();
    const info = current();
    if (editContext && context === editContext && info) {
      const title = form.elements.title.value.trim();
      const name = form.elements.name.value.trim();
      overrides.set(info.key, { title: title === DEFAULT_TITLE ? "" : title, name: name === info.name ? "" : name });
      update();
    }
    dialog.close();
    edit.focus();
  });
  paper.addEventListener("change", () => {
    try { localStorage.setItem(PAPER_KEY, paper.value); } catch {}
    update();
  });
  printName.addEventListener("input", update);
  printName.addEventListener("change", update);
  source.addEventListener("input", e => { if (!panel.contains(e.target)) update(); });
  source.addEventListener("change", e => { if (!panel.contains(e.target)) update(); });
  const watch = new MutationObserver(mutations => {
    if (mutations.some(({target}) => !panel.contains(target))) update();
  });
  for (const section of nodes(source, ".collapsible-section")) {
    watch.observe(section, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "inert"] });
  }
  window.addEventListener("resize", fitSheets);
  document.fonts?.ready.then(update);

  function hostWindow() {
    const frame = window.frameElement;
    return frame?.classList.contains("works-service-frame") ? window.parent : window;
  }
  const host = hostWindow();
  const frame = host !== window ? window.frameElement : null;
  const isActivePrint = () => active() && (!frame || (!frame.inert && host.location.pathname === "/tutor/")) && current();
  function stage(printing = false) {
    if (!isActivePrint()) return false;
    if (dirty || printing) {
      if (framePending) cancelAnimationFrame(framePending);
      render();
    }
    if (print.disabled || !sheets.length) return false;
    clearStaged?.();
    const stylesheet = document.querySelector('link[href^="/tutor/student-chart-print.css"]')?.sheet;
    if (!stylesheet) throw new Error("印刷用のスタイルを読み込めませんでした。");
    const output = host.document.createElement("main");
    output.id = PRINT_OUTPUT_ID;
    output.style.display = "none";
    output.append(...sheets.map(({page}) => host.document.importNode(page, true)));
    const style = host.document.createElement("style");
    style.media = "print";
    style.textContent = [...stylesheet.cssRules].map(rule => rule.cssText).join("\n")
      + `\n@page { size: ${paper.value === "A3" ? "A3 landscape" : "A4 portrait"}; margin: 0; }`
      + `\nbody:has(> #${PRINT_OUTPUT_ID}) > :not(#${PRINT_OUTPUT_ID}) { display: none !important; }
html:has(#${PRINT_OUTPUT_ID}), body:has(> #${PRINT_OUTPUT_ID}) { margin: 0 !important; padding: 0 !important; height: auto !important; overflow: visible !important; }
#${PRINT_OUTPUT_ID} { display: block !important; width: auto !important; margin: 0 !important; padding: 0 !important; max-width: none !important; overflow: visible !important; }`;
    host.document.head.append(style);
    host.document.body.append(output);
    const media = host.matchMedia("print");
    let started = printing || media.matches;
    const onBefore = () => { started = true; };
    const timer = host.setTimeout(() => { if (!started && !media.matches) clear(); }, 15000);
    const watchFrame = frame && new MutationObserver(() => { if (frame.inert) clear(); });
    watchFrame?.observe(frame, { attributes: true, attributeFilter: ["inert"] });
    function clear() {
      host.clearTimeout(timer);
      watchFrame?.disconnect();
      host.removeEventListener("beforeprint", onBefore);
      host.removeEventListener("afterprint", clear);
      host.removeEventListener("pagehide", clear);
      output.remove(); style.remove();
      if (clearStaged === clear) clearStaged = undefined;
    }
    host.addEventListener("beforeprint", onBefore);
    host.addEventListener("afterprint", clear);
    host.addEventListener("pagehide", clear, { once: true });
    clearStaged = clear;
    return true;
  }
  const beforePrint = () => {
    if (!clearStaged && isActivePrint()) {
      try { stage(true); } catch (err) { onFailure?.(err); }
    }
  };
  host.addEventListener("beforeprint", beforePrint);
  window.addEventListener("pagehide", () => {
    host.removeEventListener("beforeprint", beforePrint);
    clearStaged?.();
  }, { once: true });
  print.addEventListener("click", () => {
    try {
      if (stage()) host.print();
    } catch (err) {
      clearStaged?.();
      onFailure?.(err);
    }
  });
  return { reset, setContext, update };
}
