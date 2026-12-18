import {mountMaterialStation} from "./material-station.mjs?v=2face-1";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validNode=item=>uuid.test(item?.id)&&typeof item.name==="string"&&item.name.trim()!=="";
export function encodeMaterialQR(item,settings) {
  if(!validNode(item))throw Error("Invalid material");
  const {layout,paper,up,sides}=settings;
  const valid=layout==="B"
    ? ["B4","A3"].includes(paper)&&up===2&&sides==="D"
    : layout==="N"&&["A4","B5","A3","B4"].includes(paper)&&[1,2].includes(up)&&["S","D"].includes(sides);
  if(!valid)throw Error("Invalid print settings");
  return ["WORKSM1",item.id,layout,paper,up,sides].join("|");
}
async function listMaterials(folder){
  const url=new URL("/api/print-materials/catalog",location.origin);
  if(folder!==null){
    if(!uuid.test(folder))throw Error("Invalid folder");
    url.searchParams.set("folder",folder);
  }
  let token;
  try{token=localStorage.getItem("works_session_token");}catch{}
  if(!token)throw Object.assign(Error("Missing Works session"),{status:401});
  const r=await fetch(url,{headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Object.assign(Error("Could not load materials"),{status:r.status});
  const data=await r.json();
  if(!Array.isArray(data.folders)||!Array.isArray(data.files))throw Error("Invalid catalog response");
  return {folders:data.folders.filter(validNode),files:data.files.filter(x=>validNode(x)&&/\.pdf$/i.test(x.name))};
}
mountMaterialStation({list:listMaterials,encode:encodeMaterialQR});
