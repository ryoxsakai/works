import {encodeWorksPrintQR, paperSides, previewLink, targetWord1Book} from "./codec.mjs?v=5";
import {worksQRImage} from "./qrcode-view.mjs?v=1";

const $=id=>document.getElementById(id);
const modes=[["word1","単語Ⅰ"],["word2","単語Ⅱ"],["grammar1","文法Ⅰ"],["grammar2","文法Ⅱ"],["grammar3","文法Ⅲ"],["reading1","長文Ⅰ"]];
const flexPaper=new Set(["grammar1","grammar2","reading1"]);
const portraitPapers=[["A4P","A4縦"],["B5P","B5縦"]];
const landscapePapers=[["A3L","A3横"],["A4L","A4横"]];
const papersForMode=m=>flexPaper.has(m)?[...portraitPapers,...landscapePapers]:portraitPapers;
const sampleMode=new Set(["word1","grammar1"]);
const prefsKey="works_qr_station_prefs_v1";
const viewKey="works_qr_station_view_v1";
const storage={
  get(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}},
  set(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}},
};
const prefs=storage.get(prefsKey,{});
const savedView=storage.get(viewKey,{});
let mode=modes[0][0],book=null,catalog=null,engine=null,active=null;
let generation=0,viewGeneration=0,renderTimer;
const dialog=$("job-dialog");
const motion=()=>!matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad=n=>String(n).padStart(2,"0");
const choose=(value,allow,fallback)=>allow.includes(value)?value:fallback;

function node(tag,className,label){
  const x=document.createElement(tag);
  x.className=className;
  if(label!=null)x.textContent=label;
  return x;
}
function button(text,fn,className=""){
  const x=node("button",className,text);
  x.type="button";
  x.addEventListener("click",fn);
  return x;
}
function setStatus(value){
  $("station-state").textContent=value;
  $("station-state").hidden=!value;
}
function bookKey(testMode,id){return testMode+":"+id;}
const isTarget = (m,b) => m==="word1" && targetWord1Book(b.name);
const isGrammarPoints = (m,b) => m==="word1" && b.name==="文法ポイント集";
function defaults(testMode,testBook){
  const saved=prefs[bookKey(testMode,testBook.id)]??{};
  const paperCodes=papersForMode(testMode).map(([code])=>code);
  return {
    output:choose(saved.output,["Q","QA","A"],saved.withAnswer===true?"QA":"Q"),
    paper:choose(saved.paper,paperCodes,"A4P"),
    answerPaper:choose(saved.answerPaper,[...paperCodes,"same"],"same"),
    targetPaper:choose(saved.targetPaper,["A3L","A4L"],"A3L"),
    sides:!isTarget(testMode,testBook) && ["D","DL","DS"].includes(saved.sides) ? "D" : "S",
    order:choose(saved.order,["seq","random"],"seq"),
    direction:isGrammarPoints(testMode,testBook)?"meaning":choose(saved.direction,["spell","meaning"],"spell"),
    count:choose(saved.count,isTarget(testMode,testBook)?[50,100]:testMode==="word1"?[20,30,40,50]:[5,10,15,20,30,40],testMode==="word1"?50:20),
    showTitle:saved.showTitle!==false,
  };
}
function selectTab(label, value, selected, callback){
  const x=button(label,()=>callback(value));
  x.setAttribute("aria-pressed",String(value===selected));
  return x;
}
function reveal(el){
  const row=el?.parentElement;
  if(!row)return;
  const x=el.getBoundingClientRect(),r=row.getBoundingClientRect();
  if(x.left<r.left || x.right>r.right)row.scrollLeft+=x.left-r.left-3;
}
function renderTabs(){
  $("categories").replaceChildren(...modes.map(([id,title])=>selectTab(title,id,mode,selectMode)));
  $("books").replaceChildren(...catalog[mode].map(b=>{
    const x=selectTab(b.name,b.id,book?.id,selectBook);
    x.title=b.name;
    return x;
  }));
  reveal($("categories").querySelector("[aria-pressed=true]"));
  reveal($("books").querySelector("[aria-pressed=true]"));
}
function selectMode(id){
  mode=id;
  const current=(savedView.books??{})[id];
  void selectBook(catalog[id].find(b=>b.id===current)?.id??catalog[id][0]?.id);
}
async function selectBook(id){
  const request=++viewGeneration;
  book=catalog[mode].find(b=>b.id===id)??null;
  savedView.mode=mode;
  savedView.books={...savedView.books,[mode]:id};
  storage.set(viewKey,savedView);
  renderTabs();
  window.scrollTo(0,0);
  $("catalog").hidden=true;
  if(!book){setStatus("登録されている教材がありません。");return;}
  try{
    if(book.units===null){
      setStatus("単元を読み込んでいます…");
      book.units=await engine.reviewUnits(book.id);
    }
    if(request!==viewGeneration)return;
    if(!book.units.length){setStatus("表示できる単元がありません。");return;}
    setStatus("");
    renderUnits(book.units);
  }catch{
    if(request===viewGeneration)setStatus("単元を取得できませんでした。教材タブを押すと再試行できます。");
  }
}
function renderUnits(units){
  const groups=$("unit-groups"),rail=$("jump-rail");
  groups.replaceChildren();
  rail.replaceChildren();
  const every=9;
  const entries=[];
  for(let i=0;i<units.length;i+=every){
    const chunk=units.slice(i,i+every);
    const section=node("section","unit-group");
    const range=pad(i+1)+"–"+pad(i+chunk.length);
    section.append(node("h2","",range));
    const grid=node("div","unit-grid");
    for(const [index,unit] of chunk.entries()){
      const x=button("",()=>openJob(unit),"unit-card");
      if(!/^(Section|Unit|Test|第|#|\d{2}\b)/i.test(unit.label)) x.append(node("span","unit-index",pad(i+index+1)));
      x.append(node("span","unit-title",unit.label));
      grid.append(x);
    }
    section.append(grid);
    groups.append(section);
    const jump=button("",()=>section.scrollIntoView({behavior:motion()?"smooth":"instant",block:"start"}));
    jump.setAttribute("aria-label",range+"へ移動");
    jump.append(node("span","","●"),node("span","",pad(i+1)));
    rail.append(jump);
    entries.push([section,jump]);
  }
  $("catalog").hidden=false;
  document.documentElement.style.setProperty("--sticky",document.querySelector(".station-header").getBoundingClientRect().height+"px");
  // Keep the highlighted dot in sync with ordinary scrolling, too.
  window.onscroll=()=>{
    const boundary=document.querySelector(".station-header").getBoundingClientRect().bottom+15;
    let current=entries[0][1];
    for(const [section,jump] of entries) if(section.getBoundingClientRect().top<=boundary)current=jump;
    for(const [,jump] of entries) jump.setAttribute("aria-current",String(jump===current));
  };
  window.onscroll();
}

function segments(label,field,options,selected=active.settings[field]){
  const toggle=node("div","segments");
  toggle.setAttribute("role","group");
  toggle.setAttribute("aria-label",label);
  for(const [value,text] of options){
    const x=button(text,()=>{
      if(selected===value)return;
      active.settings[field]=value;
      prefs[bookKey(active.mode,active.book.id)]={...active.settings};
      storage.set(prefsKey,prefs);
      renderSettings(field);
      queueQR();
    });
    x.dataset.setting=field;
    x.dataset.value=String(value);
    x.setAttribute("aria-pressed",String(selected===value));
    toggle.append(x);
  }
  return toggle;
}
function openJob(unit){
  active={mode,book,unit,settings:defaults(mode,book),seed:Math.floor(Math.random()*2**31)};
  if((mode==="grammar1" || isGrammarPoints(mode,book)) && unit.count)active.maxCount=unit.count;
  $("job-book").textContent=book.name;
  $("job-heading").textContent=unit.label;
  renderSettings();
  dialog.showModal();
  queueQR();
}
function renderSettings(restoreFocus){
  const {mode:m,book:b,settings:p}=active;
  const target=isTarget(m,b);
  $("answer-toggle").replaceChildren(segments("印刷内容","output",[["Q","問題のみ"],["QA","解答つき"],["A","解答のみ"]]));
  const options=$("job-options");options.replaceChildren();
  const row=(label,field,choices,selected)=>{
    const x=node("div","option-row");
    x.append(node("span","option-label",label),segments(label,field,choices,selected));
    options.append(x);
  };
  const sharedPaper=m==="word1";
  const paperChoices=target&&p.count===100 ? landscapePapers : papersForMode(m);
  if(sharedPaper)row("用紙サイズ",target&&p.count===100?"targetPaper":"paper",paperChoices);
  else {
    if(p.output!=="A")row("問題サイズ","paper",paperChoices);
    if(p.output==="QA")row("解答サイズ","answerPaper",[["same","同じ"],...paperChoices]);
    if(p.output==="A")row("解答サイズ","answerPaper",paperChoices,p.answerPaper==="same"?p.paper:p.answerPaper);
  }
  if(!target)row("片面・両面","sides",[["S","片面"],["D","両面"]]);
  if(sampleMode.has(m)){
    row("出題順","order",[["seq","掲載順"],["random","ランダム"]]);
    if(m==="word1" && !isGrammarPoints(m,b))row("出題形式","direction",[["spell","意味→英語"],["meaning","英語→意味"]]);
    const counts=target?[50,100]:m==="word1"?[20,30,40,50]:[5,10,15,20,30,40];
    if(target){
      row("問題数","count",[[50,"50問・縦"],[100,"100問・横"]]);
    }
    else if(active.maxCount){
      const limited=counts.filter(n=>n<active.maxCount);
      const cap=counts.find(n=>n>=active.maxCount);
      if(cap)limited.push(cap);
      if(!limited.includes(p.count))p.count=limited.at(-1);
      row("問題数","count",limited.map(n=>[n,Math.min(n,active.maxCount)+"問"]));
    }else row("問題数","count",counts.map(n=>[n,n+"問"]));
  }
  if(m==="reading1")row("英文タイトル","showTitle",[[true,"あり"],[false,"なし"]]);
  const binding = paper => paperSides(paper,"D")==="DS" ? "短辺とじ" : "長辺とじ";
  const answer=p.answerPaper==="same"?p.paper:p.answerPaper;
  const duplexHint=p.sides==="D"
    ? (p.output==="A" ? binding(answer) : p.output==="QA" && p.paper!==answer ? `問題：${binding(p.paper)}／解答：${binding(answer)}` : binding(p.paper))
    : "";
  const shrink=(target?p.count===100&&p.targetPaper==="A4L":(p.output!=="A"&&p.paper==="A4L")||(p.output!=="Q"&&answer==="A4L"))?"A4横はA3横を約71%に縮小　":"";
  const info=shrink+(target ? "片面・白黒" : "白黒");
  options.append(node("p","fixed-info",[duplexHint,info].filter(Boolean).join("　")));
  if(restoreFocus)dialog.querySelector(`[data-setting="${restoreFocus}"][aria-pressed=true]`)?.focus({preventScroll:true});
}

function queueQR(){
  const request=++generation;
  clearTimeout(renderTimer);
  $("job-qr").replaceChildren();
  $("answer-only-preview").hidden=true;
  $("job-status").textContent="印刷条件を確認しています…";
  renderTimer=setTimeout(async()=>{
    try{
      const {mode:m,book:b,unit,settings:p,seed}=active;
      const target=isTarget(m,b);
      const problemPaper=target&&p.count===100?p.targetPaper:p.paper;
      const answerPaper=m==="word1" || p.answerPaper==="same" ? problemPaper : p.answerPaper;
      const answerOnly=p.output==="A";
      const paper=answerOnly?answerPaper:problemPaper;
      const sides=target?"S":paperSides(paper,p.sides);
      const raw=encodeWorksPrintQR({...p,mode:m,book:b.id,unit:unit.id,seed,paper,answerPaper,sides,withAnswer:p.output!=="Q",answerOnly});
      const report=raw?await deadline(engine.check(raw)):null;
      if(request!==generation||!dialog.open)return;
      if(report?.raw!==raw||!raw){
        $("job-status").textContent=report?.error||"この条件のQRを作成できませんでした。";
        return;
      }
      const svg=await worksQRImage(raw);
      if(request!==generation||!dialog.open)return;
      $("job-qr").replaceChildren(svg);
      if(answerOnly){
        const preview=$("answer-only-preview");
        preview.href=previewLink(raw,"A");
        preview.hidden=false;
      }
      const scanHint=answerOnly?"解答のみ対応の印刷ステーションで読み取れます。":"スキャナで読み取ってください。";
      $("job-status").textContent=[report.details,scanHint].filter(Boolean).join("。 ");
    }catch{
      if(request===generation&&dialog.open)$("job-status").textContent="読み込めませんでした。条件を変更するか、ページを開き直してください。";
    }
  },120);
}
function deadline(p,ms=22000){
  let timer;
  return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),ms);})]).finally(()=>clearTimeout(timer));
}

$("close-job").addEventListener("click",()=>dialog.close());
dialog.addEventListener("close",()=>{
  clearTimeout(renderTimer);++generation;
  $("job-qr").replaceChildren();
  active=null;
});
$("station-signin").addEventListener("click",async()=>{
  try{
    const {signIn}=await import("/shared/auth.js?v=15");
    try{
      localStorage.setItem("works_pending_destination","/print/");
      sessionStorage.setItem("works_print_qr_after_login_v1","station");
    }catch{}
    signIn("/tutor/");
  }catch{setStatus("ログイン画面を開けませんでした。ページを開き直してください。");}
});
async function start(){
  try{
    const frame=node("iframe","engine-frame");
    frame.title="印刷検証用";
    frame.setAttribute("aria-hidden","true");
    frame.tabIndex=-1;
    const loaded=new Promise(resolve=>frame.addEventListener("load",resolve,{once:true}));
    frame.src="/print/?qr=engine&v=print-auth-retry-1";
    $("engine-mount").append(frame);
    await deadline(loaded);
    const view=frame.contentWindow;
    const readyEvent="works-qr-engine-ready";
    let onReady;
    try{
      engine=view.worksQrEngine||await deadline(new Promise(resolve=>{
        onReady=()=>resolve(view.worksQrEngine);
        view.addEventListener(readyEvent,onReady,{once:true});
      }));
    }finally{
      if(onReady)view.removeEventListener(readyEvent,onReady);
    }
    if(!engine)throw Error("Could not load print engine");
    catalog=await deadline(engine.catalog());
    if(!catalog){
      const authState = typeof engine.authStatus === "function" ? await deadline(engine.authStatus()) : "reauth";
      setStatus(authState === "retry"
        ? "ログイン状態を確認できませんでした。通信を確認して再読み込みしてください。"
        : "WorksのGoogleログインが必要です。");
      $("auth-panel").hidden=false;
      $("ios-auth-note").hidden=!window.navigator.standalone;
      return;
    }
    $("station-tabs").hidden=false;
    selectMode(modes.some(([id])=>id===savedView.mode)?savedView.mode:"word1");
  }catch{
    setStatus("教材を読み込めませんでした。通信を確認して、ページを開き直してください。");
  }
}
new ResizeObserver(()=>{
  document.documentElement.style.setProperty("--sticky",document.querySelector(".station-header").getBoundingClientRect().height+"px");
}).observe(document.querySelector(".station-header"));
void start();
