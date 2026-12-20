import assert from "node:assert/strict";
import test from "node:test";
import {INTERPRETATION_SERIES as series, INTERPRETATION_ROUNDS, READING_SERIES, validateReadingPacket, selectReadingFile, readingFilename} from "../../print/reading1.mjs";
import {encodeWorksPrintQR, decodeWorksPrintQR} from "../../print/qr/codec.mjs";

const question = no => ({
  no, body:"She knows what to read and where to begin. We agreed that it was time to leave.",
  marked:"She knows {(what to read) and (where to begin)}.  We agreed [that it was time (to leave)].",
  translation:"訳出の確認用テキスト", points:["構造の確認用テキスト"],
});
const packet = () => ({version:1,series,rounds:[{round:1,questions:[1,2,3,4].map(question)}]});

test("interpretation round has four faithful source texts and complete guides", () => {
  assert.equal(READING_SERIES.get(series).label,"基礎英文解釈の技術");
  assert.deepEqual([...INTERPRETATION_ROUNDS],[["01","第1回"]]);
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
  const file={name:readingFilename(series),id:"test-only"};
  assert.deepEqual(selectReadingFile([file,{name:"works-reading1-basic-interpretation-expository.json"}],series),{file,edition:null});
  assert.throws(()=>selectReadingFile([file,{...file,id:"duplicate"}],series),/重複/);
});
test("first round can travel using the existing reading QR format", () => {
  const qr=encodeWorksPrintQR({mode:"reading1",book:series,unit:"01",paper:"A4P",withAnswer:true,answerPaper:"A4P",sides:"S",showTitle:false});
  assert.equal(decodeWorksPrintQR(qr).book,series);
  assert.equal(decodeWorksPrintQR(qr).unit,"01");
});
