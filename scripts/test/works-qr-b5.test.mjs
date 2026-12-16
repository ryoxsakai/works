import test from "node:test";
import assert from "node:assert/strict";
import {decodeWorksPrintQR as decode,encodeWorksPrintQR as encode,layoutPaper,paperSides,paperLabels} from "../../print/qr/codec.mjs";

test("A4 portrait modes accept B5 without changing layout or binding",()=>{
  for (const code of [
    "WTEST1:V1:2:U1:B5P:S:1:B5P:BW:50-S-M-42",
    "WTEST1:V2:TARGET-HEAD:01:B5P:S:0:N:BW:-",
    "WTEST1:G1:4:49:B5P:DL:1:A4P:BW:40-S-X-42",
    "WTEST1:G2:GRAMMAR-FINAL-STANDARD:01:A3L:DS:1:B5P:BW:-",
    "WTEST1:G3:RAPID:01:B5P:DL:1:A4P:BW:-",
    "WTEST2:R1:HIGH-CLOZE:01:B5P:DL:2:B5P:BW:T",
  ]) {
    const entry = decode(code);
    assert.ok(entry,code);
    assert.equal(encode(entry), code);
  }
  assert.equal(layoutPaper("B5P"),"A4");
  assert.equal(paperSides("B5P","DS"),"DL");
  assert.equal(paperLabels.B5P,"B5縦");
});

test("existing layouts, answer-only isolation and Target size constraints still apply",()=>{
  assert.ok(decode("WTEST1:V1:2:U1:A4L:S:1:A4L:BW:100-S-M-42"));
  assert.equal(decode("WTEST1:V1:2:U1:B5P:S:0:N:BW:100-S-M-42"),null);
  assert.equal(decode("WTEST1:V1:2:U1:A4P:S:1:B5P:BW:50-S-M-42"),null);
  assert.equal(decode("WTEST2:G3:RAPID:01:B5P:DL:2:A4P:BW:-"),null);
  assert.equal(decode("WTEST1:G3:RAPID:01:B5L:S:0:N:BW:-"),null);
});
