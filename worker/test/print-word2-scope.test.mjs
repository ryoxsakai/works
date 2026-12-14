import assert from "node:assert/strict";
import {test} from "node:test";
import {validateWord2Scope, word2ScopeLayout, formatWord2ScopeMeanings, mountWord2Scope} from "../../print/word2-scope.mjs";

function packet() {
  return {schema:1, groups:["idioms","polysemy","medical"].map(id =>
    ({id, entries:[
      {term:"Reviewed example", meanings:["語義一", "語義二"], tested:true},
      {term:"Another example", meanings:["語義三"], tested:false},
    ]}))};
}

test("scope is grouped and all senses and tested markers are preserved", () => {
  const data=packet();
  const result=validateWord2Scope(data);
  assert.deepEqual(result.map(g=>g.label),["イディオム","多義語","医系表現"]);
  assert.deepEqual(result.map(g=>g.entries),data.groups.map(g=>g.entries));
});

test("scope rejects missing, reordered, duplicate and malformed input", () => {
  for (const mutate of [
    p=>p.groups.pop(),
    p=>p.groups.reverse(),
    p=>p.groups[0].entries.push({term:"  reviewed example  ", meanings:["意味"], tested:false}),
    p=>p.groups[1].entries[0].tested="true",
    p=>p.groups[2].entries[0].meanings=[],
    p=>p.groups[1].entries[0].meanings=["invalid\u0001text"],
    p=>p.groups[1].entries[0].meanings=["a".repeat(221)],
  ]) {
    const input=packet(); mutate(input);
    assert.throws(()=>validateWord2Scope(input), /教材データ/);
  }
});

test("only polysemy meanings have ordered circled numbers", () => {
  assert.equal(formatWord2ScopeMeanings("polysemy", ["口座", "説明・報告"]), "①\u00a0口座 ／ ②\u00a0説明・報告");
  assert.equal(formatWord2ScopeMeanings("idioms", ["意味一", "意味二"]), "意味一 ／ 意味二");
  assert.equal(formatWord2ScopeMeanings("medical", ["症状"]), "症状");
  assert.match(formatWord2ScopeMeanings("polysemy", Array(24).fill("意味")), /⑳\s意味 ／ ㉑\s意味.*㉔\s意味$/u);
});

test("scope uses A4 portrait two columns or A3 landscape four columns", () => {
  assert.deepEqual(word2ScopeLayout("A4"),{paper:"A4",orientation:"portrait",columns:2});
  assert.deepEqual(word2ScopeLayout("A3"),{paper:"A3",orientation:"landscape",columns:4});
  assert.deepEqual(word2ScopeLayout(undefined),word2ScopeLayout("A4"));
});

test("one boxed heading per category, including a first row moved to the next column", () => {
  class Node {
    constructor(tag) { this.tag = tag; this.children = []; this.clientHeight = 4; }
    append(...children) {
      for (const child of children) {
        child.remove();
        this.children.push(child);
        child.parent = this;
      }
    }
    remove() {
      if (!this.parent) return;
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
      this.parent = null;
    }
    setAttribute() {}
    get scrollHeight() { return this.children.length; }
  }
  const previous = globalThis.document;
  globalThis.document = {createElement: tag => new Node(tag)};
  try {
    const groups = ["イディオム", "多義語", "医系表現"].map((label, group) => ({
      id: ["idioms", "polysemy", "medical"][group], label,
      entries: Array.from({length: [6, 8, 6][group]}, (_, index) =>
        ({term: label + index, meanings: ["意味"], tested: false})),
    }));
    const all = [];
    const pages = mountWord2Scope(groups, {columns: 2, createPage: () => {
      const columns = [new Node("div"), new Node("div")];
      all.push(...columns);
      return {children: columns};
    }});
    assert.ok(pages > 1);
    assert.deepEqual(all.flatMap(x => x.children.filter(y => y.tag === "h2")).map(x => x.textContent),
      groups.map(g => `${g.label} ${g.entries.length}`));
    for (const column of all) {
      assert.ok(column.children.length <= column.clientHeight);
      for (const [i, item] of column.children.entries()) {
        if (item.tag === "h2") {
          const row = column.children[i + 1];
          assert.equal(row.children[0].children[1].textContent, item.textContent.replace(/ \d+$/u, "") + "0");
        }
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
