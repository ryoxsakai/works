import {worksQRImage} from "./qrcode-view.mjs?v=material-byte-1";
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(label,onClick,cls)=>{const b=el("button",label,cls);b.type="button";b.onclick=onClick;return b;};
const byId=id=>document.getElementById(id);
const PREF="works_material_qr_options_v1";
const papers={N:["A4","B5","A3","B4"],B:["B4","A3"]};
export function normalizedPrefs(src={}) {
  const layout=src.layout==="B"?"B":"N";
  return {layout,paper:papers[layout].includes(src.paper)?src.paper:layout==="B"?"B4":"A4",up:layout==="B"||src.up===2?2:1,sides:layout==="B"||src.sides==="D"?"D":"S"};
}
export function mountMaterialStation({list,encode}) {
  const toolbar=byId("print-kind"), panel=byId("material-panel"), status=byId("material-state");
  const nav=byId("material-folders"), rows=byId("material-rows"), dialog=byId("material-dialog");
  const options=byId("material-options"), qr=byId("material-qr"), qrStatus=byId("material-qr-status");
  let shown=false, path=[], loading=0, renderGeneration=0, current=null, prefs;
  try {prefs=JSON.parse(localStorage.getItem(PREF))??{};}catch{prefs={};}
  if(!prefs||typeof prefs!=="object"||Array.isArray(prefs))prefs={};
  function selectMode(material) {
    if(shown===material)return;
    shown=material; toolbar.querySelectorAll("button").forEach((b,i)=>b.setAttribute("aria-pressed",String(i===Number(shown))));
    document.body.classList.toggle("material-print-active",material);
    if(material){panel.hidden=false;void renderFolder();}
    else{panel.hidden=true;if(dialog.open)dialog.close();}
  }
  toolbar.append(btn("テスト印刷",()=>selectMode(false)),btn("教材印刷",()=>selectMode(true)));
  toolbar.firstElementChild.setAttribute("aria-pressed","true");
  toolbar.lastElementChild.setAttribute("aria-pressed","false");
  function showStatus(message){status.textContent=message;status.hidden=!message;}
  async function renderFolder(){
    const request=++loading;
    nav.replaceChildren(btn("教材管理",()=>{path=[];void renderFolder();}));
    for(const [index,item] of path.entries())nav.append(btn(item.name,()=>{path=path.slice(0,index+1);void renderFolder();}));
    rows.replaceChildren();showStatus("教材を読み込んでいます…");
    try {
      const result=await list(path.at(-1)?.id??null);
      if(request!==loading||!shown)return;
      const folders=result.folders??[], pdfs=result.files??[];
      for(const item of folders)rows.append(btn("📁 "+item.name,()=>{path=[...path,item];void renderFolder();},"unit-card material-row"));
      for(const item of pdfs)rows.append(btn(item.name,()=>open(item),"unit-card material-row"));
      showStatus(rows.childNodes.length?"":"このフォルダに印刷できるPDFはありません。");
    }catch(e) {
      if(request!==loading||!shown)return;
      showStatus(e?.status===401?"教材印刷にはWorksへのログインが必要です。":"教材を取得できませんでした。");
      if(e?.status===401)rows.append(btn("Googleでログイン",()=>byId("station-signin").click(),"primary"));
      rows.append(btn("再試行",()=>void renderFolder()));
    }
  }
  function open(item) {
    current={item,settings:normalizedPrefs(Object.hasOwn(prefs,String(item.id))?prefs[item.id]:{})};
    byId("material-name").textContent=item.name;
    dialog.showModal();
    render();
  }
  function group(title,items,value,set){
    const row=el("div",null,"material-option-row");
    row.append(el("div",title,"material-label"));
    const choices=el("div",null,"segments");
    for(const [code,label] of items){
      const b=btn(label,()=>set(code));
      b.setAttribute("aria-pressed",String(code===value)); choices.append(b);
    }
    row.append(choices);return row;
  }
  function set(key,v){
    const old=current.settings;
    current.settings=normalizedPrefs({...old,[key]:v,...(key==="layout"&&v!==old.layout?{sides:"S",up:1,paper:null}:{})});
    prefs={...prefs,[String(current.item.id)]:current.settings};
    try {localStorage.setItem(PREF,JSON.stringify(prefs));}catch{}
    render();
  }
  async function render(){
    const request=++renderGeneration, {item,settings}=current;
    const {layout,paper,up,sides}=settings;
    options.replaceChildren(
      group("印刷形式",[["N","通常印刷"],["B","冊子印刷"]],layout,v=>set("layout",v)),
      group("用紙",papers[layout].map(p=>[p,p]),paper,v=>set("paper",v)),
      ...(layout==="N"?[
        group("面付け",[[1,"1面"],[2,"2面（2up）"]],up,v=>set("up",v)),
        group("印刷面",[["S","片面"],["D","両面"]],sides,v=>set("sides",v))
      ]:[el("p","両面・短辺とじ。仕上がりは"+(paper==="B4"?"B5":"A4")+"です。","notice")]));
    qr.replaceChildren();qrStatus.textContent="QRを作成しています…";
    try{
      const img=await worksQRImage(await encode(item,settings),{mode:"Byte",label:"教材印刷用QRコード"});
      if(request!==renderGeneration||!dialog.open)return;
      qr.replaceChildren(img);
      qrStatus.textContent="白黒・1部。印刷ステーションで読み取ってください。";
    }catch {
      if(request===renderGeneration&&dialog.open)qrStatus.textContent="この条件のQRを作成できませんでした。";
    }
  }
  byId("material-close").onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>{++renderGeneration;qr.replaceChildren();current=null;});
}
