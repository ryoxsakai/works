const desktop = "(min-width: 720px)";
const heading = "授業予定一覧";
const paperRules = `
  *{box-sizing:border-box}
  body{margin:0;color:#162436;background:#fff;font-family:"M PLUS 2","Noto Sans CJK JP",system-ui,sans-serif;font-size:11pt;line-height:1.5}
  .schedule-print-paper h4{font-size:17pt;margin:0;color:#1e4c93}
  .schedule-print-paper header{border-top:1.2mm solid #1e4c93;border-bottom:1px solid #8ca5c6;padding:2mm 0;margin-bottom:5mm}
  .schedule-print-paper p{margin:0}
  .schedule-print-paper table{width:100%;table-layout:fixed;border-collapse:collapse}
  .schedule-print-paper th,.schedule-print-paper td{text-align:left;vertical-align:top;border-bottom:1px solid #c6d6eb;padding:2.2mm 1.5mm;overflow-wrap:anywhere;white-space:pre-wrap}
  .schedule-print-paper th{color:#1e4c93}
  .schedule-print-paper th:first-child{width:20%}
  .schedule-print-paper th:nth-child(2){width:28%}
  .schedule-print-paper tr{break-inside:avoid}
  @page{size:A4 portrait;margin:12mm}
`;
export function schedulePrintRows(list) {
  return Array.from(list.querySelectorAll(".event-item:not(.event-empty-slot)"), event => ({
    time: Array.from(event.querySelectorAll(".event-time > :not([hidden])"), label => label.textContent.trim()).filter(Boolean).join("\n"),
    name: event.querySelector(".event-student-name")?.textContent.trim() || "",
    plan: event.querySelector(".event-details > div:first-child dd")?.textContent.trim() || "",
  })).filter(row => row.name);
}
export function renderSchedulePrint(date, list) {
  const panel=document.getElementById("schedule-print-panel");
  if (!panel) return;
  const output=panel.querySelector(".schedule-print-paper");
  const rows=schedulePrintRows(list);
  const add=(parent,tag,value)=>{const el=document.createElement(tag); if(value)el.textContent=value; parent.append(el);return el;};
  output.replaceChildren();
  const header=add(output,"header");
  add(header,"h4",heading);
  const [year,month,day]=date.split("-").map(Number);
  add(header,"p",`${year}年${month}月${day}日（${"日月火水木金土"[new Date(year,month-1,day).getDay()]}）`);
  if (!rows.length) add(output,"p","印刷する授業予定はありません。");
  else {
    const table=add(output,"table"), head=add(add(table,"thead"),"tr");
    ["時限・時刻","生徒・授業","授業予定"].forEach(value=>add(head,"th",value).scope="col");
    const body=add(table,"tbody");
    for(const row of rows) {
      const tr=add(body,"tr"); [row.time,row.name,row.plan].forEach(value=>add(tr,"td",value));
    }
  }
  panel.querySelector("#run-schedule-print").disabled=!rows.length||rows.some(row=>row.plan==="読み込み中…");
}
export function connectSchedulePrint() {
  const panel=document.getElementById("schedule-print-panel");
  const trigger=document.getElementById("print-schedule");
  const run=document.getElementById("run-schedule-print");
  const media=matchMedia(desktop);
  const all=document.querySelector("[data-page-tab-panel='schedule']");
  trigger.addEventListener("click",()=>{
    if (!media.matches||all.hidden||panel.hidden) return;
    panel.scrollIntoView({block:"start"});
    panel.focus({preventScroll:true});
  });
  run.addEventListener("click",()=>{
    if (!media.matches||all.hidden||panel.hidden||run.disabled) return;
    const frame=document.createElement("iframe");
    frame.title="授業予定一覧の印刷";frame.className="schedule-print-frame";
    document.body.append(frame);
    const d=frame.contentDocument, win=frame.contentWindow;
    if (!d||typeof win?.print!=="function") {frame.remove();return;}
    d.title=heading;
    const style=d.createElement("style"); style.textContent=paperRules;d.head.append(style);
    d.body.append(d.importNode(panel.querySelector(".schedule-print-paper"),true));
    win.addEventListener("afterprint",()=>frame.remove(),{once:true});
    try {win.focus();win.print();}
    finally {setTimeout(()=>frame.remove(),60000);}
  });
}
