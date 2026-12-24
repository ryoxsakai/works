import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {attachReadingTitles,READING_SERIES} from "../print/reading1.mjs";

const code = readFileSync(new URL("../print/app.js", import.meta.url), "utf8");
const loader = code.slice(code.indexOf("async function loadReadingPacket("), code.indexOf("\nfunction paginateReading("));
const series = "high-cloze";
const privatePath = "/print/private-packets/reading1/" + series;
const privateTitles = "/print/private-packets/reading1-titles";
const folders = "/material-library/folders";
const files = "/material-library/files?folder_id=f";
const legacyTitle = "/material-library/files/title/download";
const legacyPacket = "/material-library/files/base/download";
const data = {series, sourceMarker:"private", rounds:[{round:1,title:"A sample"}]};
const titleData = {version:1, series:{[series]:[{title:"A sample",titleJa:"日本語題名"}]}};
const input = (overrides={}) => ({[privatePath]:{packet:data,edition:null}, [privateTitles]:null, [folders]:[], ...overrides});

function fixture(routes) {
  const calls = [];
  const apiGet = async (path, options) => {
    calls.push(path);
    assert.equal(options.cache,false);
    if (!Object.hasOwn(routes,path)) throw new Error("unexpected " + path);
    const v = routes[path];
    if (v instanceof Error) throw v;
    return v;
  };
  const load = new Function("apiGet", "READING_FOLDER", "READING_TITLES_FILE", "READING_TITLES_MAX_BYTES", "READING_MAX_BYTES", "selectReadingFile", "validateReadingPacket", "attachReadingTitles","READING_SERIES", loader+"\nreturn loadReadingPacket;")(
    apiGet, "reading", "titles.json", 1000, 1000,
    list=>({file:list.find(f=>f.id==="base"),edition:null}),
    (name,packet)=>{assert.equal(name,series);return packet;}, attachReadingTitles, READING_SERIES
  );
  return {calls,load:wantsTitle=>load(series,wantsTitle)};
}
const folderList = [{id:"f",name:"reading",parent_id:null}];
const fileList = [{id:"base",name:"base.json",size:500},{id:"title",name:"titles.json",size:100}];

let f = fixture(input());
assert.equal(await f.load(true),data);
assert.deepEqual(f.calls,[privatePath,privateTitles,folders]);

f = fixture(input({[folders]:folderList,[files]:fileList,[legacyTitle]:titleData}));
assert.equal((await f.load(true)).rounds[0].titleJa,"日本語題名");
assert.deepEqual(f.calls,[privatePath,privateTitles,folders,files,legacyTitle]);

f = fixture(input({[privateTitles]:{packet:titleData}}));
assert.equal((await f.load(true)).rounds[0].titleJa,"日本語題名");
assert.deepEqual(f.calls,[privatePath,privateTitles]);

f = fixture(input({[privatePath]:null,[folders]:folderList,[files]:fileList,[legacyPacket]:{...data,sourceMarker:"legacy"},[legacyTitle]:titleData}));
const legacy = await f.load(true);
assert.equal(legacy.sourceMarker,"legacy");
assert.equal(legacy.rounds[0].titleJa,"日本語題名");

f = fixture(input({[folders]:new Error("legacy library unavailable")}));
assert.equal(await f.load(true),data);
f = fixture(input());
assert.equal(await f.load(false),data);
assert.deepEqual(f.calls,[privatePath]);
f = fixture(input({[privatePath]:{packet:data,edition:"lexical"}}));
assert.equal(await f.load(true),data);
assert.deepEqual(f.calls,[privatePath]);

for (const path of [privatePath,privateTitles]) {
  for (const status of [401,403,503]) {
    f = fixture(input({[path]:new Error(String(status))}));
    await assert.rejects(f.load(true),new RegExp(String(status)));
    assert.equal(f.calls.includes(folders),false);
  }
}
console.log("Reading I optional title fallback passed");
