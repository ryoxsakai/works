import assert from "node:assert/strict";
import {test} from "node:test";
import {renderPrintMarkup,renderWordBank,escapePrintText} from "../../print/markup.mjs";
import {jInlineChoices,jChoiceColumns,jOrderParts,jInlineChoiceParts,jRoleResponseLabels,jPrintedNo,jSharedMatchingResponse,jDefaultOptionLabels,jPatternTranslation,jComplementResponse} from "../../print/j-source-layout.mjs";

test("common explicit markup is allow-listed, labels are source-compatible, text is escaped", () => {
  const html=renderPrintMarkup('[bold]A < B[/bold] [underlined label="a" label-shape="parenthesis" style="double"]word[/underlined] [blank mode="parenthesis" label="A" /] [blank mode="underline" label="2" label-position="before-subscript" /] [ref type="blank" mode="bracket"]A[/ref] [circled label="2" /] [subscript]S[/subscript]');
  assert.match(html,/<strong>A &lt; B<\/strong>/);
  assert.match(html,/<small class="works-markup-underlined-label">\(ａ\)<\/small><u class="works-markup-double">word<\/u>/);
  assert.match(html, /mode-parenthesis">\(<span class="works-markup-blank-entry">Ａ<\/span>\)/);
  assert.match(html, /works-markup-blank-label">２<\/small>/);
  assert.match(html, /mode-bracket is-ref/);
  assert.match(html, /works-markup-choice">②<\/span>/);
  assert.match(html, /<sub>S<\/sub>/);
  assert.equal(renderPrintMarkup('[blank mode="wrong" /]'),escapePrintText('[blank mode="wrong" /]'));
  assert.equal(renderPrintMarkup('[bold onclick="alert(1)"]<img src=x>[/bold]'),escapePrintText('[bold onclick="alert(1)"]<img src=x>[/bold]'));
  assert.equal(renderPrintMarkup('[bold]open'),escapePrintText('[bold]open'));
  assert.match(renderPrintMarkup('[underlined label=“10”]safe[/underlined]'),/>10<\/small>/);
  assert.match(renderPrintMarkup('[blank mode="parenthesis" label="B" label-shape="circle" /]'),/>Ⓑ<\/span>/);
  assert.equal(renderPrintMarkup('plain [A] <i>text</i>'), 'plain [A] &lt;i&gt;text&lt;/i&gt;');
});

test("inline slash and bracketed banks retain each option, including phrases", () => {
  const html=renderPrintMarkup('Use [word-bank layout="inline" frame="parentheses" separator="slash"]set off / a red flag[/word-bank] now.');
  assert.match(html,/Use <span class="works-markup-bank is-inline frame-parentheses">\( <span class="works-markup-bank-item">set off \/<\/span> <span class="works-markup-bank-item">a red flag<\/span> \)<\/span> now\./);
  assert.match(renderWordBank(["a < b","x"],{layout:"inline",frame:"brackets",separator:"slash"}),/a &lt; b/);
  assert.equal(renderWordBank(["one","two"],{layout:"inline",columns:"3"}),null);
  assert.equal(renderPrintMarkup('[word-bank columns="2"]one\ntwo[/word-bank]').includes("cols-2"),true);
});

test("J layout preserves explicit answers and never invents order bank or multiple-slot placement", () => {
  assert.equal(jInlineChoices("Use (a / b / c) and (x / y / z)."),true);
  assert.equal(jInlineChoices("(a) note (b)"),false);
  assert.equal(jChoiceColumns(["short","brief","tiny","small"],false),4);
  assert.equal(jChoiceColumns(["long ".repeat(5),"short"],false),2);
  assert.equal(jChoiceColumns(["A synthetic sentence with sufficient length to occupy a line by itself.","small"],false),1);
  assert.equal(jChoiceColumns(["one","two","three","four"],true),2);
  assert.equal(jChoiceColumns(["one","two","three","four","five"],true,"j-grammar-c"),3);
  assert.equal(jChoiceColumns(["one","two","three","four","five"],false,"j-grammar-c"),3);
  assert.deepEqual(jDefaultOptionLabels({kind:"choice",options:["one","two","three","four","five"]},"j-grammar-c"),["a","b","c","d","e"]);
  assert.deepEqual(jOrderParts("日本文。We [ did / it ] yesterday.",[]),{
    prefix:"We",suffix:"yesterday.",replace:{before:"日本文。We ",after:" yesterday.",items:["did","it"]},bankMatches:true});
  assert.deepEqual(jOrderParts("She ( ).",["opened","it"]),{
    prefix:"She",suffix:".",replace:{before:"She ",after:".",items:["opened","it"]},bankMatches:true});
  assert.equal(jOrderParts("She ( ) ( ).",["opened","it"]).replace,null);
  assert.equal(jOrderParts("We [ did / it ].",["other","option"]).replace,null);
  assert.equal(jOrderParts("We [word-bank layout=\"inline\" frame=\"brackets\" separator=\"slash\"]did / it[/word-bank] after.",[]).suffix,"after.");
  const q={kind:"choice",stem:"She ( ) now.",options:["runs","walks"]};
  const direction="（　）内から適切なものを選びなさい。";
  assert.deepEqual(jInlineChoiceParts(q,direction,"j-grammar-a"),{before:"She ",after:" now."});
  assert.equal(jInlineChoiceParts(q,direction,"j-grammar-c"),null);
  assert.equal(jInlineChoiceParts(q,"次の選択肢から選びなさい。","j-grammar-a"),null);
  assert.equal(jInlineChoiceParts({...q,stem:"She ( ) ( )."},direction,"j-grammar-b"),null);
  assert.equal(jInlineChoiceParts({...q,optionLabels:["a","b"]},direction,"j-grammar-b"),null);
});

test("A grammatical-role answer blanks are based only on explicitly numbered underlines",()=>{
  const direction="英文の下線部が S、 V、 M のいずれであるか答えなさい。";
  assert.deepEqual(jRoleResponseLabels(direction,["①","③","④"]),["①","③","④"]);
  assert.deepEqual(jRoleResponseLabels(direction.replace("いずれ","いずれか"),["①","②"]),["①","②"]);
  assert.equal(jRoleResponseLabels(direction,["①","①"]),null);
  assert.equal(jRoleResponseLabels(direction,["(a)","(b)"]),null);
  assert.equal(jRoleResponseLabels("誤りを訂正しなさい。",["①","②"]),null);
});

test("J source numbers remove zero-padding only on display and shared matching requires explicit structure",()=>{
  assert.equal(jPrintedNo("01"),"1");
  assert.equal(jPrintedNo("001-a"),"001-a");
  const question={kind:"fill",stem:"Sample.",options:[]};
  const directions="次の各英文の文型と同じ文型のものを選びなさい。";
  assert.equal(jSharedMatchingResponse(question,directions,"j-grammar-b",["one","two"]),true);
  assert.equal(jSharedMatchingResponse(question,directions,"j-grammar-c",["one","two"]),false);
  assert.equal(jSharedMatchingResponse(question,directions,"j-grammar-b",null),false);
  assert.equal(jSharedMatchingResponse({...question,options:["one"]},directions,"j-grammar-b",["one","two"]),false);
});

test("A's pattern and translation or single-underline C/O response require precise directions",()=>{
  assert.equal(jPatternTranslation("英文の文型を答え、和訳しなさい。"),true);
  assert.equal(jPatternTranslation("下線部の英文の文型を答え、和訳しなさい。"),true);
  assert.equal(jPatternTranslation("英文を和訳しなさい。"),false);
  assert.equal(jComplementResponse("英文の下線部が補語ならC、目的語ならOと答えなさい。",1),true);
  assert.equal(jComplementResponse("英文の下線部が補語ならC、目的語ならOと答えなさい。",2),false);
  assert.equal(jComplementResponse("下線部の誤りを選びなさい。",1),false);
});
