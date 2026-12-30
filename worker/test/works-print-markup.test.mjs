import assert from "node:assert/strict";
import {test} from "node:test";
import {renderPrintMarkup,renderWordBank,escapePrintText,renderAnswerMarkup} from "../../print/markup.mjs";
import {jInlineChoices,jChoiceColumns,jOrderParts,jInlineChoiceParts,jRoleResponseLabels,jPrintedNo,jSharedMatchingResponse,jDefaultOptionLabels,jPatternTranslation,jComplementResponse,jBankSlotPrompt,jCorrectionResponse,jCompactBExplanation} from "../../print/j-source-layout.mjs";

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

test("answer and explanation legacy underlines render safely without creating writing blanks or labels",()=>{
  const source='① [[u:synthetic <word>]] [u]label-less[/u] [[ua:alpha]] [[u2:number]] ( )\n[bold]note[/bold]';
  const html=renderAnswerMarkup(source);
  assert.match(html,/^① <span class="u-seg"><u>synthetic &lt;word&gt;<\/u><\/span>/);
  assert.match(html,/<span class="u-seg"><u>label-less<\/u><\/span>/);
  assert.match(html,/<span class="u-no">\(a\)<\/span><u>alpha<\/u>/);
  assert.match(html,/<span class="u-no">②<\/span><u>number<\/u>/);
  assert.match(html,/ \( \)\n<strong>note<\/strong>$/);
  assert.doesNotMatch(html,/works-markup-blank|g-blank|\[\[u/);
  assert.equal(renderAnswerMarkup('literal ( ) and <img src=x>'), 'literal ( ) and &lt;img src=x&gt;');
  assert.match(renderAnswerMarkup('__word__',{grammar1000:true}),/<u>word<\/u>/);
  assert.equal(renderAnswerMarkup('__word__'),'__word__');
});

test("B13 through B17 exact general instruction is restricted to a single unlabelled inline selection",()=>{
  const q={kind:"choice",stem:"A sample ( ) now.",options:["works","worked"],answerLabel:1,answer:"works"};
  const initial=JSON.stringify(q);
  const short="適切なものを選びなさい。";
  const long="適切なものを選びなさい。指示のあるものはそれに従って答えなさい。";
  for (const unit of ["13","14","15","16","17"]) {
    for (const direction of [short,long," 適切なものを選びなさい "," 適切なものを選びなさい。\n指示のあるものはそれに従って答えなさい "]) {
      assert.deepEqual(jInlineChoiceParts(q,direction,"j-grammar-b",{unit}),{before:"A sample ",after:" now."});
    }
  }
  assert.deepEqual(jInlineChoiceParts({...q,stem:"( ) is the sample.",options:["This","That","It"]},short,"j-grammar-b",{unit:"15"}),{before:"",after:" is the sample."});
  for (const unit of ["01","12","18",""]) assert.equal(jInlineChoiceParts(q,short,"j-grammar-b",{unit}),null);
  for (const series of ["j-grammar-a","j-grammar-c","random-review-basic"]) assert.equal(jInlineChoiceParts(q,short,series,{unit:"17"}),null);
  assert.equal(jInlineChoiceParts(q,short+"内容が一致するものを", "j-grammar-b",{unit:"17"}),null);
  assert.equal(jInlineChoiceParts(q,short,"j-grammar-b",{unit:"17",sharedOptions:["one","two"]}),null);
  for (const bad of [
    {...q,kind:"order"},{...q,combination:true},{...q,optionLabels:["a","b"]},
    {...q,stem:"( )"},{...q,stem:"Select a sentence. ( )"},
    {...q,stem:"A ( ) and ( ) sample."},{...q,stem:"A ( ) and ( A ) sample."},
    {...q,stem:"A ( ) and [blank mode=\"parenthesis\" /] sample."},
    {...q,stem:"A ( ) sample. [ one / two ]"},
    {...q,stem:"A ( ) sample. [word-bank]one / two[/word-bank]"},
    {...q,options:["one","two","three","four"]},
  ]) assert.equal(jInlineChoiceParts(bad,short,"j-grammar-b",{unit:"17"}),null,JSON.stringify(bad));
  assert.equal(JSON.stringify(q),initial);
});


test("J B dialogue choices require a quote-bounded reply",()=>{
  const q={kind:"choice",options:["yes","no","maybe"]};
  const d="適切なものを選びなさい。", series="j-grammar-b";
  for (const stem of ['“Do you agree?” “Well! ( ).”','“Do you agree?” “( ).”','"Do you agree?" "( )."','"Do you agree?" "Well! ( )."']) {
    assert.ok(jInlineChoiceParts({...q,stem},d,series,{unit:"13"}),stem);
  }
  for (const stem of ['“Do you agree?” ( ).','“Do you agree?” “Well! ( ).','Select a sentence. ( )','“Do you agree?” “( ) ( ).”']) {
    assert.equal(jInlineChoiceParts({...q,stem},d,series,{unit:"13"}),null,stem);
  }
});

test("J C fill-in word bank retains order kind without a second answer line",()=>{
 const q={kind:"order",options:[],stem:"〈空所に［ ］内の語（句）を入れて英文を完成させなさい〉\n合成例。\nA ( ) ( ) sample.\n[one / two]",answer:"one two"};
 assert.equal(jBankSlotPrompt(q,"j-grammar-c"),true);
 assert.equal(jBankSlotPrompt({...q,stem:q.stem.replace("なさい〉","なさい。ただし1語不要〉")},"j-grammar-c"),true);
 for(const stem of [q.stem.replace("空所に［ ］内の語（句）を入れて英文を完成させなさい","並べかえなさい"),q.stem.replace("( ) ( )","( )"),q.stem.replace("[one / two]","one / two"),q.stem.replace("[one / two]","[one]")]) assert.equal(jBankSlotPrompt({...q,stem},"j-grammar-c"),false);
 assert.equal(jBankSlotPrompt(q,"j-grammar-a"),false);
 assert.equal(jBankSlotPrompt({...q,options:["one","two"]},"j-grammar-c"),false);
});

test("J original correction response is restricted to the verified source instructions",()=>{
 const q={kind:"error_correction",no:1,options:[]};
 const select="〔第1文型②〕下線部のうち誤っているものを選んで正しく直しなさい。誤りがなければ○と答えなさい。";
 const check="次の英文の下線部が正しければ○を、間違っていれば正しい答えを書きなさい。";
 assert.deepEqual(jCorrectionResponse(q,select,"j-grammar-a","01",["(a)","(b)","(c)"]),{labels:[]});
 for(const [series,unit] of [["j-grammar-a","02"],["j-grammar-a","03"],["j-grammar-b","02"]]) assert.deepEqual(jCorrectionResponse(q,check,series,unit,[]),{labels:[]});
 assert.deepEqual(jCorrectionResponse({...q,no:50},check,"j-grammar-a","02",["(a)","(b)","(c)"]),{labels:["(a)","(b)","(c)"]});
 assert.equal(jCorrectionResponse({...q,no:50},check,"j-grammar-a","02",["(a)","(b)"]),null);
 assert.equal(jCorrectionResponse(q,check,"j-grammar-c","02",[]),null);
 assert.equal(jCorrectionResponse(q,check,"j-grammar-a","08",[]),null);
 assert.equal(jCorrectionResponse(q,"誤りを訂正しなさい","j-grammar-a","02",[]),null);
 assert.equal(jCorrectionResponse({...q,options:["x","y"]},check,"j-grammar-a","02",[]),null);
});


test("J A07 word change and A17 fill-classified corrections retain right response only in verified rows",()=>{
 const word={kind:"fill",no:1,options:[],stem:"A (sample) phrase."};
 const change="日本文に合うように、（ ）内の語を変化させなさい。";
 assert.deepEqual(jCorrectionResponse(word,change,"j-grammar-a","07",[]),{labels:[]});
 assert.equal(jCorrectionResponse({...word,no:5},change,"j-grammar-a","07",[]),null);
 assert.equal(jCorrectionResponse({...word,stem:"A ( ) phrase."},change,"j-grammar-a","07",[]),null);
 assert.equal(jCorrectionResponse(word,change,"j-grammar-c","07",[]),null);
 const check="次の英文の下線部が正しければ〇を、間違っていれば正しい答えを書きなさい。";
 const prep={...word,no:22,stem:"A [[u:sample]] phrase."};
 assert.deepEqual(jCorrectionResponse(prep,check,"j-grammar-a","17",[]),{labels:[]});
 assert.equal(jCorrectionResponse({...prep,no:24},check,"j-grammar-a","17",[]),null);
 assert.equal(jCorrectionResponse(prep,check,"j-grammar-a","02",[]),null);
});

test("B-only quoted translation and commentary share a line, without flattening other breaks",()=>{
  const b="j-grammar-b";
  assert.equal(jCompactBExplanation("「例文です。」\n文法説明。\n次の段落。",b),"「例文です。」　文法説明。\n次の段落。");
  assert.equal(jCompactBExplanation("「（a）例。\n（b）別の例。」\n[bold]説明[/bold]",b),"「（a）例。\n（b）別の例。」　[bold]説明[/bold]");
  assert.equal(jCompactBExplanation("「例。」\r\n説明。",b),"「例。」　説明。");
  assert.equal(jCompactBExplanation("「例。」\n\n別段落。",b),"「例。」\n\n別段落。");
  assert.equal(jCompactBExplanation("説明。\n「引用。」",b),"説明。\n「引用。」");
  assert.equal(jCompactBExplanation("「例。」\n説明。","j-grammar-a"),"「例。」\n説明。");
  assert.equal(jCompactBExplanation("「例。」\n説明。","j-grammar-c"),"「例。」\n説明。");
});
