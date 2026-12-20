import assert from "node:assert/strict";
import test from "node:test";
import {INTERPRETATION_STANDARD_FILE, INTERPRETATION_SVOC_FILE, extendInterpretation, INTERPRETATION_SERIES as series, INTERPRETATION_ROUNDS, INTERPRETATION_ANNOTATED_FILE, READING_SERIES, validateReadingPacket, selectReadingFile, readingFilename} from "../../print/reading1.mjs";
import {encodeWorksPrintQR, decodeWorksPrintQR} from "../../print/qr/codec.mjs";

const question = no => ({
  no, body:"She knows what to read and where to begin. We agreed that it was time to leave.",
  marked:"She knows {(what to read) and (where to begin)}.  We agreed [that it was time (to leave)].",
  translation:"訳出の確認用テキスト", points:["構造の確認用テキスト"],
});
const packet = () => ({version:1,series,rounds:[{round:1,questions:[1,2,3,4].map(question)}]});

test("interpretation round has four faithful source texts and complete guides", () => {
  assert.equal(READING_SERIES.get(series).label,"英文解釈 Standard");
  assert.equal(INTERPRETATION_ROUNDS.size,25);
  assert.equal(INTERPRETATION_ROUNDS.get("25"),"第25回");
  assert.equal(validateReadingPacket(series,packet()).rounds[0].questions.length,4);
  for (const mutate of [
    p=>p.rounds[0].questions.pop(),
    p=>p.rounds[0].questions[0].marked=p.rounds[0].questions[0].marked.replace("agreed","agree"),
    p=>p.rounds[0].questions[0].marked=p.rounds[0].questions[0].marked.replace("]",")"),
    p=>p.rounds[0].questions[0].points=[],
    p=>p.rounds[0].questions[1].no=1,
  ]) {
    const p=packet();
    mutate(p);
    assert.throws(()=>validateReadingPacket(series,p));
  }
});
test("interpretation looks up exactly one authenticated workbook, never an old edition", () => {
  const file={name:INTERPRETATION_STANDARD_FILE,id:"test-only"};
  assert.deepEqual(selectReadingFile([{name:readingFilename(series)},{name:INTERPRETATION_SVOC_FILE}],series),{file:null,edition:null});
  assert.deepEqual(selectReadingFile([file,{name:"works-reading1-basic-interpretation-expository.json"}],series),{file,edition:"standard"});
  assert.throws(()=>selectReadingFile([file,{...file,id:"duplicate"}],series),/重複/);
});
test("archived annotated packets still validate independently", () => {
  const p=packet();
  assert.throws(()=>validateReadingPacket(series,p,{requireEdition:"subjects"}));
  for (const q of p.rounds[0].questions) {
    const start=q.marked.indexOf("We");
    q.subjects=[{start:0,end:3,label:"S"},{start,end:start+2,label:"S′"}];
  }
  assert.equal(validateReadingPacket(series,p,{requireEdition:"subjects"}),p);
  for (const edit of [
    q=>q.subjects[1].start=0,
    q=>q.subjects[0].end=2,
    q=>q.subjects[0].label="V",
    q=>q.subjects[1].end=1500,
  ]) {
    const copy=structuredClone(p);
    edit(copy.rounds[0].questions[0]);
    assert.throws(()=>validateReadingPacket(series,copy,{requireEdition:"subjects"}));
  }
});
test("round 25 can travel using the existing reading QR format", () => {
  const qr=encodeWorksPrintQR({mode:"reading1",book:series,unit:"25",paper:"A4P",withAnswer:true,answerPaper:"A4P",sides:"S",showTitle:false});
  assert.equal(decodeWorksPrintQR(qr).book,series);
  assert.equal(decodeWorksPrintQR(qr).unit,"25");
});

test("append nine annotated rounds while preserving the original four questions", () => {
  const base = packet();
  const extra = {...base, rounds:Array.from({length:9}, (_, i) => ({
    round:i+2, questions:Array.from({length:4}, (_, j) => ({
      ...question(5+4*i+j), subjects:[{start:0,end:3,label:"S"}]
    }))
  }))};
  const result = extendInterpretation(base,extra);
  assert.equal(result.rounds[0],base.rounds[0]);
  assert.equal(result.rounds[9].questions[3].no,40);
  assert.equal(base.rounds.length,1);
  extra.rounds[8].questions[3].no=39;
  assert.throws(()=>extendInterpretation(base,extra));
  extra.rounds.pop();
  assert.throws(()=>extendInterpretation(base,extra));
});

test("validate the 25-round SVOC edition and disallow crossing or partial spans", () => {
  const roles=[{start:0,end:3,label:"S"},{start:4,end:9,label:"V"},{start:10,end:25,label:"O"},{start:12,end:16,label:"O′"}];
  const data={version:1,series,edition:"standard",rounds:Array.from({length:25},(_,i)=>({round:i+1,
    questions:Array.from({length:4},(_,j)=>({...question(4*i+j+1),roles}))}))};
  const check=()=>validateReadingPacket(series,data,{requireEdition:"standard"});
  assert.equal(check(),data);
  roles[3].end=29;
  assert.throws(check);
  roles[3].end=15;
  assert.throws(check);
  roles[3].end=16;
  roles[3].label="X";
  assert.throws(check);
});

test("shared start may nest an outer clause and its first member", () => {
  const roles=[{start:0,end:8,label:"S"},{start:0,end:4,label:"S′"},{start:9,end:13,label:"V"}];
  const data={version:1,series,edition:"standard",rounds:Array.from({length:25},(_,i)=>({round:i+1,questions:Array.from({length:4},(_,j)=>({
    ...question(i*4+j+1),body:"What ran fell.",marked:"What ran fell.",roles
  }))}))};
  assert.equal(validateReadingPacket(series,data,{requireEdition:"standard"}),data);
  roles[1].end=13;
  assert.throws(()=>validateReadingPacket(series,data,{requireEdition:"standard"}));
});


test("Basic has a separate private workbook and preserves Standard QR identifiers", async () => {
  const {INTERPRETATION_BASIC_SERIES: basic, INTERPRETATION_BASIC_FILE} = await import("../../print/reading1.mjs");
  const make = (key, edition, rounds) => ({version:1,series:key,edition,
    rounds:Array.from({length:rounds},(_,i)=>({round:i+1,questions:Array.from({length:4},(_,j)=>({
      no:4*i+j+1,body:"They sang.",marked:"They sang.",points:["確認"],translation:"彼らは歌った。",
      roles:[{start:0,end:4,label:"S"},{start:5,end:9,label:"V"}]
    }))}))});
  const basicFile = {name:INTERPRETATION_BASIC_FILE,id:"basic"};
  const standardFile = {name:INTERPRETATION_STANDARD_FILE,id:"standard"};
  assert.equal(READING_SERIES.get(basic).label,"英文解釈 Basic");
  assert.deepEqual(selectReadingFile([standardFile,basicFile],basic),{file:basicFile,edition:"basic"});
  assert.deepEqual(selectReadingFile([standardFile,basicFile],series),{file:standardFile,edition:"standard"});
  assert.deepEqual(selectReadingFile([standardFile],basic),{file:null,edition:null});
  const data=make(basic,"basic",10);
  assert.equal(validateReadingPacket(basic,data,{requireEdition:"basic"}),data);
  assert.throws(()=>validateReadingPacket(basic,make(basic,"basic",11)));
  assert.throws(()=>validateReadingPacket(basic,make(basic,"standard",10)));
  assert.throws(()=>validateReadingPacket(series,data,{requireEdition:"standard"}));
  assert.equal(decodeWorksPrintQR(encodeWorksPrintQR({mode:"reading1",book:basic,unit:"10",paper:"A4P",withAnswer:true,answerPaper:"A4P",sides:"S"})).book,basic);
});
