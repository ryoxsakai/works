import {mountMaterialStation} from "./material-station.mjs?v=2face-1";
import {uuid,validNode,encodeMaterialQR} from "./material-codec.mjs";
export {encodeMaterialQR};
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
