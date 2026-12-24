// Read-only print snapshot: reuse the production QR codec, print API and packet
// validators. No network fetch, general material access, writes or printer calls.
import { encodeWorksPrintQR, decodeWorksPrintQR, targetWord1Book, landscapePaper, paperSides, paperLabels, sideLabels, previewLink } from "../../print/qr/codec.mjs";
import { handlePrintRoutes } from "./print.js";
import { GRAMMAR3_BOOKS, GRAMMAR3_FOLDER, GRAMMAR3_LIMIT, validateGrammar3 } from "../../print/grammar3.mjs";
import { READING_SERIES, READING_FOLDER, READING_MAX_BYTES, READING_TITLES_FILE, READING_TITLES_MAX_BYTES, selectReadingFile, validateReadingPacket, attachReadingTitles } from "../../print/reading1.mjs";
import { isTextGrammarSeries } from "./print-fixed-grammar.js";
import { isWord2Range } from "./print-fixed-word2.js";

const limit = 900_000;
const origin = "https://works.lrnr.jp";
const enc = new TextEncoder();
const error = (status, message) => Object.assign(new Error(message), {status});
const isObject = x => x && typeof x === "object" && !Array.isArray(x);
const sha = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(text))), b => b.toString(16).padStart(2,"0")).join("");
const allowed = ["mode","book","unit","paper","sides","withAnswer","answerOnly","answerPaper","count","order","direction","seed","showTitle"];
const paper = {type:"string",enum:["A4P","B5P","A4L","A3L"]};

export const printIntegrationTools = [{
  name:"prepare_works_test_print",
  description:"既存のテスト印刷QRと同じ設定・指定教材の読み取り専用PDF用スナップショット。QRのみの表示用リンクと、クラウドCLIで印刷用PDFを作成できる限定データを返します。紙への印刷は行いません。ページ数・紙面は実際のレンダリング後に確認し、QRは最新版の教材を参照するため過去版を固定するものではありません。",
  inputSchema:{type:"object",additionalProperties:false,properties:{
    raw:{type:"string",description:"既存のWTEST1またはWTEST2"},
    config:{type:"object",additionalProperties:false,required:["mode","book","unit","paper","sides"],properties:{
      mode:{type:"string",enum:["word1","word2","grammar1","grammar2","grammar3","reading1"]},book:{type:"string"},unit:{type:"string"},paper,
      sides:{type:"string",enum:["S","DL","DS"]},withAnswer:{type:"boolean"},answerOnly:{type:"boolean"},answerPaper:paper,
      count:{type:"integer",minimum:1,maximum:100},order:{type:"string",enum:["seq","random"]},direction:{type:"string",enum:["meaning","spell"]},
      seed:{type:"integer",minimum:0,maximum:2147483647},showTitle:{type:"boolean"}
    }}
  },oneOf:[{required:["raw"]},{required:["config"]}]},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}
}];

function jobFrom(args) {
  if(!isObject(args) || Object.keys(args).length!==1) throw error(400,"rawまたはconfigのみ指定してください。");
  let raw;
  if(Object.hasOwn(args,"raw")) raw=args.raw;
  else if(Object.hasOwn(args,"config") && isObject(args.config)) {
    const config=args.config;
    if(Object.keys(config).some(k=>!allowed.includes(k)) ||
      !["mode","book","unit","paper","sides"].every(k=>typeof config[k]==="string") ||
      ["withAnswer","answerOnly","showTitle"].some(k=>Object.hasOwn(config,k)&&typeof config[k]!=="boolean") ||
      (config.answerOnly && config.withAnswer===false))
      throw error(400,"印刷条件が正しくありません。");
    raw=encodeWorksPrintQR(config);
  }
  const job=decodeWorksPrintQR(raw);
  if(!job) throw error(400,"QRの形式・用紙設定が正しくありません。");
  return job;
}

function emptyResponse(body,status=200) {return {status,body};}

async function readApi(env,path) {
  // The caller constructs every path after validating the QR via the existing codec.
  const url=new URL(path,origin);
  const res=await handlePrintRoutes(url,new Request(url),env,(data,headers,status)=>Response.json(data,{headers,status}),{});
  if(!res) throw error(404,"この印刷データは利用できません。");
  const body=await res.json();
  return emptyResponse(body,res.status);
}

function validated(data) {
  if(data.status===409) throw error(409,"教材の保存版と原教材が一致しません。再取得してください。");
  if(data.status!==200) throw error(404,"指定された教材・回の印刷データが見つかりません。");
  return data.body;
}

async function legacyFolder(env,folderName) {
  if(!env.MATERIALS_DB || !env.MATERIALS_BUCKET) throw error(404,"教材の保存先が利用できません。");
  const {results:folders}=await env.MATERIALS_DB.prepare("SELECT id,name,parent_id FROM material_folders WHERE parent_id IS NULL AND name=? LIMIT 2").bind(folderName).all();
  if(folders.length!==1) throw error(404,"対象教材フォルダを特定できません。");
  return folders[0];
}

async function legacyFiles(env,folder,names) {
  const {results}=await env.MATERIALS_DB.prepare("SELECT id,name,folder_id,size,object_key FROM material_files WHERE folder_id=? AND name IN ("+names.map(()=>"?").join(",")+")").bind(folder.id,...names).all();
  return results;
}

async function legacyRead(env,file,max) {
  if(!file || file.object_key!=="materials/"+file.id || !Number.isSafeInteger(file.size) || file.size<1 || file.size>max)
    throw error(404,"正しい教材ファイルを特定できません。");
  const object=await env.MATERIALS_BUCKET.get(file.object_key);
  if(!object || object.size!==file.size) throw error(409,"教材ファイルが変化しました。再取得してください。");
  const packet=await object.json();
  if(!isObject(packet)) throw error(400,"教材ファイルが正しいJSONではありません。");
  return packet;
}

function addLegacySnapshot(responses,folder,files) {
  const safeFiles=files.map(({id,name,size,folder_id})=>({id,name,size,folder_id}));
  responses["/api/material-library/folders"]=emptyResponse([folder]);
  responses["/api/material-library/files?folder_id="+encodeURIComponent(folder.id)]=emptyResponse(safeFiles);
}

async function grammar3Snapshot(env,job,responses) {
  const known=GRAMMAR3_BOOKS.get(job.book);
  if(!known) throw error(404,"文法Ⅲ教材が見つかりません。");
  const path="/api/print/private-packets/grammar3/"+job.book;
  const primary=await readApi(env,path);
  responses[path]=primary;
  let units;
  if(primary.status===200) units=validateGrammar3(primary.body.packet);
  else if(primary.status===404) {
    const folder=await legacyFolder(env,GRAMMAR3_FOLDER);
    const files=await legacyFiles(env,folder,[known[1]]);
    if(files.length!==1) throw error(404,"文法Ⅲの教材ファイルを特定できません。");
    const packet=await legacyRead(env,files[0],GRAMMAR3_LIMIT);
    units=validateGrammar3(packet);
    addLegacySnapshot(responses,folder,files);
    responses["/api/material-library/files/"+encodeURIComponent(files[0].id)+"/download"]=emptyResponse(packet);
  } else validated(primary);
  if(!units.some(u=>u.id===job.unit)) throw error(404,"指定した単元がありません。");
}

async function readingSnapshot(env,job,responses) {
  const rule=READING_SERIES.get(job.book);
  if(!rule) throw error(404,"長文Ⅰ教材が見つかりません。");
  const path="/api/print/private-packets/reading1/"+job.book;
  const primary=await readApi(env,path);
  let data;
  if(primary) responses[path]=primary;
  if(primary?.status===200) {
    data=validateReadingPacket(job.book,primary.body.packet,{requireEdition:primary.body.edition});
    if(!primary.body.edition && job.showTitle && job.withAnswer) {
      const titlePath="/api/print/private-packets/reading1-titles";
      const titles=await readApi(env,titlePath);
      responses[titlePath]=titles;
      if(titles.status===200) attachReadingTitles(data,titles.body.packet);
      else if(titles.status===404) {
        // The existing browser treats an absent optional legacy title as null.
        await legacyTitles(env,responses,data);
      } else validated(titles);
    }
  } else {
    if(primary && primary.status!==404) validated(primary);
    const folder=await legacyFolder(env,READING_FOLDER);
    const names=rule.interpretation
      ? [job.book==="english-interpretation-basic"?"works-reading1-english-basic-10.json":"works-reading1-english-standard-25.json"]
      : ["works-reading1-"+job.book+(job.book.endsWith("cloze")?"-lexical.json":".json"),"works-reading1-"+job.book+"-expository.json","works-reading1-"+job.book+".json"];
    const all=await legacyFiles(env,folder,[...new Set([...names,READING_TITLES_FILE])]);
    const {file,edition}=selectReadingFile(all,job.book);
    const packet=await legacyRead(env,file,READING_MAX_BYTES);
    data=validateReadingPacket(job.book,packet,{requireEdition:edition});
    const selected=[file];
    responses["/api/material-library/files/"+encodeURIComponent(file.id)+"/download"]=emptyResponse(packet);
    if(!edition && !rule.interpretation && job.showTitle && job.withAnswer) {
      const title=all.filter(f=>f.name===READING_TITLES_FILE);
      if(title.length===1) {
        try{
          const packet=await legacyRead(env,title[0],READING_TITLES_MAX_BYTES);
          attachReadingTitles(data,packet);
          responses["/api/material-library/files/"+encodeURIComponent(title[0].id)+"/download"]=emptyResponse(packet);
          selected.push(title[0]);
        }catch{}
      }
    }
    addLegacySnapshot(responses,folder,selected);
  }
  if(!data?.rounds?.some(r=>Number(r.round)===Number(job.unit))) throw error(404,"指定した回がありません。");
}

async function legacyTitles(env,responses,data) {
  responses["/api/material-library/folders"]=emptyResponse([]);
  try{
    const folder=await legacyFolder(env,READING_FOLDER);
    const files=await legacyFiles(env,folder,[READING_TITLES_FILE]);
    if(files.length!==1) return;
    const packet=await legacyRead(env,files[0],READING_TITLES_MAX_BYTES);
    attachReadingTitles(data,packet);
    addLegacySnapshot(responses,folder,files);
    responses["/api/material-library/files/"+encodeURIComponent(files[0].id)+"/download"]=emptyResponse(packet);
  }catch{}
}

async function prepare(env,args) {
  const job=jobFrom(args);
  const responses={
    "/api/print/word-books":emptyResponse([]),
    "/api/print/grammar-books":emptyResponse([]),
    "/api/print/grammar2/medical-availability":emptyResponse({unit01:false,units:[]})
  };
  switch(job.mode) {
    case "word1": {
      const path="/api/print/word-books";
      const rows=validated(await readApi(env,path));
      const b=rows.find(b=>String(b.id)===job.book);
      if(!b || b.min_no==null || b.max_no==null || (landscapePaper(job.paper)&&!targetWord1Book(b.name)) ||
        (b.name==="文法ポイント集"&&job.direction!=="meaning"))
        throw error(404,"単語Ⅰの教材または出題条件がありません。");
      const params=new URLSearchParams({target:"head"});
      if(job.unit.startsWith("U")) {
        const n=Number(job.unit.slice(1));
        if(b.units?.length?!b.units.some(s=>s.section_no===n):n<Math.ceil(b.min_no/100)||n>Math.ceil(b.max_no/100)||Math.ceil(b.max_no/100)-Math.ceil(b.min_no/100)>=48)
          throw error(404,"指定した講・セクションがありません。");
        params.set("sections",n);
      } else {
        const [from,to]=job.unit.slice(1).split("-").map(Number);
        if(from<b.min_no||to>b.max_no) throw error(404,"指定範囲がありません。");
        params.set("from",from);params.set("to",to);
      }
      const entries="/api/print/word-books/"+job.book+"/entries?"+params;
      const selected=await readApi(env,entries),pool=validated(selected);
      if(!Array.isArray(pool)||!pool.length||pool.length>=5000) throw error(409,"出題候補の全件を確認できません。範囲を狭くしてください。");
      responses[path]=emptyResponse([b]);responses[entries]=selected;
      break;
    }
    case "grammar1": {
      const path="/api/print/grammar-books";
      const b=validated(await readApi(env,path)).find(b=>String(b.id)===job.book);
      const unit=b?.units.find(u=>String(u.id)===job.unit);
      if(!unit || !unit.question_count || unit.question_count>=5000) throw error(404,"指定された文法Ⅰの単元を確認できません。");
      const entries="/api/print/grammar-questions?unit_ids="+job.unit;
      const selected=await readApi(env,entries);
      if(validated(selected).length!==unit.question_count) throw error(409,"文法Ⅰの教材が変更されました。再取得してください。");
      responses[path]=emptyResponse([{...b,units:[unit]}]);responses[entries]=selected;
      break;
    }
    case "word2": {
      if(!isWord2Range(job.book,job.unit)) throw error(404,"指定した単語Ⅱの回がありません。");
      const path="/api/print/word2/"+job.book+"/"+job.unit;
      const r=await readApi(env,path);validated(r);responses[path]=r;break;
    }
    case "grammar2": {
      if(!isTextGrammarSeries(job.book,Number(job.unit))) throw error(404,"指定した文法Ⅱの回がありません。");
      const path="/api/print/grammar2/"+job.book+"/text/"+job.unit;
      const r=await readApi(env,path);validated(r);responses[path]=r;
      if(job.book==="grammar-1000-medical") {
        const availability="/api/print/grammar2/medical-availability";
        const actual=validated(await readApi(env,availability));
        if(!actual.units.includes(job.unit)) throw error(409,"指定した単元が利用できません。");
        responses[availability]=emptyResponse({unit01:job.unit==="01",units:[job.unit]});
      }
      break;
    }
    case "grammar3": await grammar3Snapshot(env,job,responses);break;
    case "reading1": await readingSnapshot(env,job,responses);break;
  }
  const parts=[];
  for(const part of ["Q","A"]) {
    if(part==="Q"?job.answerOnly:!job.withAnswer)continue;
    const size=part==="Q"?job.paper:job.answerPaper;
    const sides=paperSides(size,job.sides);
    parts.push({part,paper:size,paper_label:paperLabels[size],sides,sides_label:sideLabels[sides],preview_url:origin+previewLink(job.raw,part),pages:null});
  }
  const bundle={format:"works-print-snapshot-v1",raw:job.raw,parts,responses};
  const serial=JSON.stringify(bundle);
  if(enc.encode(serial).length>limit)throw error(413,"選択した教材のPDF用データが大きすぎます。範囲を狭くしてください。");
  return { ...bundle, snapshot_sha256:await sha(serial), validation_level:"data_validated_not_rendered",physical_print:false,
    note:"認証済みの限定データです。公開URLにアップロードしないでください。QRは現在の教材を参照し、PDFはこのスナップショットから作成します。ページ数はクラウドCLIで確認してください。" };
}

export async function callPrintIntegration(env,name,args,auth) {
  if(env.WORKS_PRINT_MANAGEMENT_ENABLED!=="true" || !auth?.fid ||
    !["print:read","print:manage"].includes(auth.scope) ||
    !auth.email || auth.email.toLowerCase()!==env.ALLOWED_EMAIL?.toLowerCase())
    throw error(403,"テスト印刷専用の接続が必要です。");
  if(name!=="prepare_works_test_print")throw error(404,"Unknown tool");
  return prepare(env,args);
}

// The PDF material scope is distinct from the test-print scope. Reuse the
// scanner's actual file/canonical-key/archive eligibility and header checks.
// No byte contents or general file paths are returned by this settings tool.
export const materialPrintIntegrationTools=[{
  name:"prepare_works_material_print",
  description:"教材管理の既存のPDFをIDで特定し、印刷ステーション対応の教材印刷QRと用紙条件を確認する。PDFは送信・変更しない。冊子印刷はA3/B4、2面・両面固定。実際のPDFページ数と面付けは印刷ステーションで確認する。",
  inputSchema:{type:"object",additionalProperties:false,required:["file_id","settings"],properties:{
    file_id:{type:"string"},
    settings:{type:"object",additionalProperties:false,required:["layout","paper","up","sides"],properties:{
      layout:{type:"string",enum:["N","B"]},paper:{type:"string",enum:["A4","B5","A3","B4"]},up:{type:"integer",enum:[1,2]},sides:{type:"string",enum:["S","D"]}
    }}
  }},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}
}];
export async function callMaterialPrintIntegration(env,name,args,auth){
  if(env.WORKS_MATERIAL_MANAGEMENT_ENABLED!=="true" || !auth?.fid ||
    !["materials:read","materials:manage"].includes(auth.scope) ||
    !auth.email || auth.email.toLowerCase()!==env.ALLOWED_EMAIL?.toLowerCase())throw error(403,"教材管理専用の接続が必要です。");
  if(name!=="prepare_works_material_print")throw error(404,"Unknown tool");
  const {uuid,encodeMaterialQR}=await import("../../print/qr/material-codec.mjs");
  const {handlePrintMaterials}=await import("./print-materials.js");
  if(!isObject(args)||Object.keys(args).length!==2||typeof args.file_id!=="string"||!uuid.test(args.file_id)||!isObject(args.settings)||Object.keys(args.settings).length!==4)
    throw error(400,"正確なPDFファイルID・用紙設定を指定してください。");
  const db=env.MATERIALS_DB,bucket=env.MATERIALS_BUCKET;
  if(!db||!bucket)throw error(404,"教材管理の保存先が利用できません。");
  // Only the selected file's name/size are exposed, and only after the same
  // visibility/canonical-PDF checks used by the station.
  const query="SELECT id,name,size,object_key,folder_id,mime_type FROM material_files WHERE id=?";
  const file=await db.prepare(query).bind(args.file_id).first();
  if(!file)throw error(404,"教材PDFが見つかりません。");
  let raw;
  try{raw=encodeMaterialQR(file,args.settings);}catch{throw error(400,"指定された用紙・面付け条件は利用できません。");}
  const res=await handlePrintMaterials(new Request(env.ALLOWED_ORIGIN+"/api/print-materials/pdf?id="+args.file_id),env,{
    db,bucket,
    readFolders:async()=>(await db.prepare("SELECT f.*, (SELECT COUNT(*) FROM material_folders c WHERE c.parent_id=f.id) AS folder_count, (SELECT COUNT(*) FROM material_files x WHERE x.folder_id=f.id) AS file_count FROM material_folders f").all()).results,
    headers:{}
  });
  if(res.status!==200)throw error(404,"印刷可能な教材PDFが確認できません。");
  await res.body?.cancel();
  const current=await db.prepare(query).bind(args.file_id).first();
  if(JSON.stringify(current)!==JSON.stringify(file))throw error(409,"教材PDFが確認中に変更されました。再取得してください。");
  const st=args.settings;
  return {raw, file:{id:file.id,name:file.name,size:file.size},settings:{...st,
      layout_label:st.layout==="B"?"冊子":"通常",sides_label:st.sides==="D"?"両面":"片面",up_label:st.up+"面"},
    pdf_pages:null,validation_level:"station_pdf_eligible_not_rendered",physical_print:false,
    note:"QRは教材IDと印刷条件のみです。PDFページ数・実際の面付けは既存の印刷ステーションで確認します。プリンターには送信していません。"};
}
