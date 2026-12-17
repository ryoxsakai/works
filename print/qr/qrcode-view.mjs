let generator;
function loadGenerator() {
  if (typeof window.qrcode === "function") return Promise.resolve(window.qrcode);
  if (generator) return generator;
  generator = new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="/print/qr/qrcode-generator-2.0.4.js";
    script.onload=()=>typeof window.qrcode==="function" ? resolve(window.qrcode) : reject(new Error("QRを作成できませんでした。"));
    script.onerror=()=>reject(new Error("QRの作成機能を読み込めませんでした。"));
    document.head.append(script);
  }).catch(error=>{generator=null;throw error;});
  return generator;
}
export async function worksQRImage(payload,{mode="Alphanumeric",label="テスト印刷用QRコード"}={}) {
  const q=(await loadGenerator())(0,"M");
  q.addData(payload,mode);q.make();
  const ns="http://www.w3.org/2000/svg",n=q.getModuleCount(),size=String(n+8);
  const svg=document.createElementNS(ns,"svg"),white=document.createElementNS(ns,"rect"),black=document.createElementNS(ns,"path");
  for(const [key,value] of [["viewBox","0 0 "+size+" "+size],["width",size],["height",size],
    ["role","img"],["aria-label",label],["shape-rendering","crispEdges"]]) svg.setAttribute(key,value);
  white.setAttribute("width",size);white.setAttribute("height",size);white.setAttribute("fill","#fff");
  const d=[];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d.push("M"+(x+4)+","+(y+4)+"h1v1h-1z");
  black.setAttribute("fill","#000");black.setAttribute("d",d.join(""));
  svg.append(white,black);
  return svg;
}
