// Works test-print's safe, opt-in subset of Exam MARKUP.md. This module emits
// HTML only from hard-coded templates; source text and labels are always escaped.
export const escapePrintText = text => String(text ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const paired = new Set(["underlined", "bold", "italic", "subscript", "superscript", "word-bank", "ref"]);
const atomic = new Set(["blank", "choice", "circled"]);
const token = /\[(\/?)(underlined|bold|italic|subscript|superscript|word-bank|ref|blank|choice|circled)(?=[\s/\]])([^\]\r\n]*)\]/g;
const attrPattern = /^\s*([a-z-]+)\s*=\s*(?:"([^"]*)"|“([^”]*)”)/;
const safeLabel = value => value != null && /^[\p{L}\p{N}①-㉟⓪ⓐ-ⓩⒶ-Ⓩ㋐-㋾()（）.′″-]{1,12}$/u.test(value);
const values = (attrs, schema) => Object.keys(attrs).every(k => Object.hasOwn(schema,k) && schema[k](attrs[k]));
const oneOf = (...allowed) => value => allowed.includes(value);
const labelSpec = {label:safeLabel, "label-shape":oneOf("circle","parenthesis","boxed")};
const blankModes = ["parenthesis", "parentheses", "bracket", "boxed", "underline"];

function parseAttrs(raw) {
  const attrs = Object.create(null);
  let rest = raw;
  while (rest.trim()) {
    const match = rest.match(attrPattern);
    if (!match || Object.hasOwn(attrs, match[1])) return null;
    attrs[match[1]] = match[2] ?? match[3];
    rest = rest.slice(match[0].length);
  }
  return attrs;
}

function circled(label) {
  const n = Number(label);
  if (/^\d+$/.test(label)) {
    if (n === 0) return "⓪";
    if (n >= 1 && n <= 20) return String.fromCodePoint(0x2460 + n - 1);
    if (n >= 21 && n <= 35) return String.fromCodePoint(0x3251 + n - 21);
    if (n >= 36 && n <= 50) return String.fromCodePoint(0x32b1 + n - 36);
  }
  if (/^[a-z]$/.test(label)) return String.fromCodePoint(0x24d0 + label.charCodeAt(0) - 97);
  if (/^[A-Z]$/.test(label)) return String.fromCodePoint(0x24b6 + label.charCodeAt(0) - 65);
  const kana = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヰヱヲ";
  if (kana.includes(label) && [...label].length === 1) return String.fromCodePoint(0x32d0 + kana.indexOf(label));
  return label;
}
const full = value => value.replace(/^[A-Za-z0-9]$|(?<=^[（(])[A-Za-z0-9](?=[）)]$)/g, char =>
  String.fromCodePoint(char.charCodeAt(0) + 0xfee0));
function displayLabel(label, shape, wide = true) {
  if (!label) return "";
  const normalized = label.normalize("NFKC");
  if (shape === "circle") return circled(normalized);
  const shown = wide ? full(label) : label;
  return shape === "parenthesis" ? "(" + shown + ")" : shown;
}

function renderBlank(attrs, reference = false) {
  if (!values(attrs, {...labelSpec, mode:oneOf(...blankModes), size:oneOf("wide","full"),
      hint:value=>/^[a-zA-Z]$/.test(value), "label-position":oneOf("before-subscript")}) ||
    (attrs.label && attrs.hint) || (attrs["label-position"] && (attrs.mode !== "underline" || !attrs.label || attrs.size === "full")) ||
    (attrs.hint && reference) || (reference && !attrs.label)) return null;
  const mode = attrs.mode === "parentheses" ? "parenthesis" : attrs.mode || "boxed";
  const size = attrs.size ? " size-" + attrs.size : "";
  const shaped = attrs["label-shape"] === "boxed" ? " works-markup-label-box" : "";
  const label = escapePrintText(displayLabel(attrs.label, attrs["label-shape"]));
  const sub = attrs["label-position"] && label ? '<small class="works-markup-blank-label' + shaped + '">' + label + '</small>' : "";
  const entry = attrs.hint ? escapePrintText(attrs.hint) : sub ? "" : label;
  const hint = attrs.hint ? " is-hint" : "";
  const body = '<span class="works-markup-blank-entry' + hint + '">' + (entry ? (!sub && shaped ? '<span class="works-markup-label-box">' + entry + '</span>' : entry) : "&nbsp;") + '</span>';
  const [left,right] = mode === "parenthesis" ? ["(",")"] : mode === "bracket" ? ["[","]"] : ["",""];
  return '<span class="works-markup-blank g-blank mode-' + mode + size + (reference ? " is-ref" : "") + '">' +
    sub + left + body + right + '</span>';
}

export function renderWordBank(items, attrs = {}) {
  if (!values(attrs, {layout:oneOf("inline","grid"), frame:oneOf("none","brackets","parentheses","box"),
      boxed:oneOf("true","false"), columns:value=>/^[1-5]$/.test(value),
      separator:oneOf("slash","comma","dot","space")}) ||
      (attrs.frame && attrs.boxed) || (attrs.columns && (attrs.layout === "inline" || ["brackets","parentheses"].includes(attrs.frame))) ||
      !items.length || items.some(item => !item.trim())) return null;
  const frame = attrs.frame || (attrs.boxed === "true" ? "box" : "none");
  const inline = attrs.layout === "inline" || ["brackets","parentheses"].includes(frame);
  const delimiter = {slash:" / ", comma:", ", dot:"・", space:"　"}[attrs.separator] || (inline ? " " : "");
  const [left,right] = frame === "brackets" ? ["[ "," ]"] : frame === "parentheses" ? ["( "," )"] : ["",""];
  const pieces = items.map((item,i) => '<span class="works-markup-bank-item">' + escapePrintText(item) +
    (i < items.length - 1 ? escapePrintText(delimiter.trimEnd()) : "") + '</span>');
  return '<span class="works-markup-bank ' + (inline ? "is-inline" : "is-grid") + " frame-" + frame +
    (attrs.columns ? " cols-" + attrs.columns : "") + '">' + left + pieces.join(inline ? delimiter.slice(delimiter.trimEnd().length) : "") + right + '</span>';
}

function parseBank(text) {
  const clean = text.trim();
  if (!clean) return [];
  const split = /\r?\n/.test(clean) ? /\r?\n/ : /\s+[/／]\s+/.test(clean) ? /\s+[/／]\s+/ :
    /[,，]/.test(clean) ? /[,，]/ : /\s+/;
  return clean.split(split).map(item=>item.trim()).filter(Boolean);
}

function validClosing(part) { return part[1] && !part[3].trim(); }
function matchClose(tokens, i) {
  let depth = 1;
  const name = tokens[i][2];
  for (let j = i+1; j < tokens.length; j++) {
    if (tokens[j][2] !== name) continue;
    if (validClosing(tokens[j])) {
      if (--depth === 0) return j;
    } else if (!tokens[j][1] && !tokens[j][3].trimEnd().endsWith("/")) depth++;
  }
  return -1;
}

function renderAtomic(name, attrs) {
  if (name === "blank") return renderBlank(attrs);
  if (!attrs.label || !values(attrs, {label:safeLabel,mode:oneOf("circle","parenthesis","period","plain")})) return null;
  const mode = name === "circled" ? "circle" : attrs.mode || "circle";
  const label = mode === "period" ? attrs.label + "." : displayLabel(attrs.label, mode, false);
  return '<span class="works-markup-choice">' + escapePrintText(label) + '</span>';
}

function renderPair(name, attrs, body, rendered) {
  if (name === "word-bank") return renderWordBank(parseBank(body),attrs);
  if (name === "ref") {
    if (!values(attrs, {type:oneOf("blank"),mode:oneOf(...blankModes),size:oneOf("wide","full")}) ||
        !safeLabel(body)) return null;
    if (attrs.type === "blank") return renderBlank({mode:attrs.mode || "parenthesis",...(attrs.size?{size:attrs.size}:{}),label:body},true);
    return '<span class="works-markup-ref">' + escapePrintText(body) + '</span>';
  }
  if (name === "underlined") {
    if (!values(attrs, {...labelSpec,style:oneOf("double","wavy")}) || !body.trim()) return null;
    const label = attrs.label ? '<small class="works-markup-underlined-label' +
      (attrs["label-shape"] === "boxed" ? " works-markup-label-box" : "") + '">' +
      escapePrintText(displayLabel(attrs.label,attrs["label-shape"])) + '</small>' : "";
    const style = attrs.style ? ' class="works-markup-' + attrs.style + '"' : "";
    return '<span class="works-markup-underlined">' + label + '<u'+style+'>' + rendered() + '</u></span>';
  }
  if (Object.keys(attrs).length || !body.trim()) return null;
  const tag = {bold:"strong",italic:"em",subscript:"sub",superscript:"sup"}[name];
  return '<'+tag+'>' + rendered() + '</'+tag+'>';
}

// Unknown/malformed explicit tags are not interpreted. Their literal form is
// preserved for repair; generated markup is never fed back into legacy regexes.
export function renderPrintMarkup(source, {plain = escapePrintText} = {}) {
  const text = String(source ?? "");
  const tokens = [...text.matchAll(token)];
  if (!tokens.length) return plain(text);
  const render = (start, end, from, to, depth = 0) => {
    if (depth > 12) return escapePrintText(text.slice(start,end));
    let html = "", pos = start;
    for (let i=from; i<to; i++) {
      const match = tokens[i];
      const raw = match[0], name = match[2], attrsRaw = match[3], self = attrsRaw.trimEnd().endsWith("/");
      html += plain(text.slice(pos,match.index));
      const attrs = !match[1] && parseAttrs(self ? attrsRaw.trimEnd().slice(0,-1) : attrsRaw);
      if (attrs && atomic.has(name) && self) {
        html += renderAtomic(name,attrs) ?? escapePrintText(raw);
      } else if (attrs && paired.has(name) && !self) {
        const close = matchClose(tokens,i);
        if (close !== -1 && close < to) {
          const stop = tokens[close];
          const body = text.slice(match.index+raw.length,stop.index);
          const rendered = () => render(match.index+raw.length,stop.index,i+1,close,depth+1);
          html += renderPair(name,attrs,body,rendered) ??
            escapePrintText(text.slice(match.index,stop.index+stop[0].length));
          pos = stop.index+stop[0].length;
          i = close;
          continue;
        }
        html += escapePrintText(raw);
      } else html += escapePrintText(raw);
      pos = match.index+raw.length;
    }
    return html + plain(text.slice(pos,end));
  };
  return render(0,text.length,0,tokens.length);
}

// Answer/explanation prose uses the same safe explicit markup as questions,
// plus the historical underline tags. Unlike formatQuestionText, no implicit
// writing blanks or automatic question labels are introduced here.
export function renderAnswerMarkup(source, {grammar1000 = false} = {}) {
  return renderPrintMarkup(source, {plain: part => {
    if (grammar1000) part = part.replace(/(?<!_)__([^_\n]+)__(?!_)/g, (_, body) => '[[u:' + body + ']]');
    return escapePrintText(part).replace(/\[u\]([\s\S]*?)\[\/u\]|\[\[u(10|[1-9a-j])?:([\s\S]*?)\]\]/g,
      (_, original, number, marked) => {
        const label = number ? '<span class="u-no">' +
          (/^[a-j]$/.test(number) ? '(' + number + ')' : circled(number)) + '</span>' : '';
        return '<span class="u-seg">' + label + '<u>' + (original ?? marked) + '</u></span>';
      });
  }});
}
