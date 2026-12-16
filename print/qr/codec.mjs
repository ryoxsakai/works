export const MODE_CODES = Object.freeze({word1:"V1", word2:"V2", grammar1:"G1", grammar2:"G2", grammar3:"G3", reading1:"R1"});
const MODES = Object.fromEntries(Object.entries(MODE_CODES).map(([k,v])=>[v,k]));
const NUM = /^[1-9][0-9]{0,8}$/;
const BOOK = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const FIXED_UNIT = /^(?:0[1-9]|[1-9][0-9])$/;
const WORD_UNIT = /^U([1-9][0-9]{0,3})$/;
const RANGE = /^R([1-9][0-9]{0,5})-([1-9][0-9]{0,5})$/;
const SAMPLE = /^([1-9][0-9]{0,2})-([SR])-([SMX])-(0|[1-9][0-9]{0,9})$/;

export function targetWord1Book(name) {
  return /^(?:(?:英単語|英熟語)\s*)?Target\s*(?:1900|1400|1000)(?=\s|$)/i.test(String(name).normalize("NFKC").trim());
}
export const landscapePaper = paper => paper === "A3L" || paper === "A4L";
export const layoutPaper = paper => landscapePaper(paper) ? "A3" : "A4";
export const paperSides = (paper, sides) => sides === "S" ? "S" : landscapePaper(paper) ? "DS" : "DL";

function supportedPaper(mode, paper) {
  return paper === "A4P" || paper === "B5P" ||
    (landscapePaper(paper) && ["word1","grammar1","grammar2","reading1"].includes(mode));
}

function modeFields(mode, book, unit, paper, option) {
  if (book.length > 28 || !BOOK.test(book)) return null;
  const sampling = mode === "word1" || mode === "grammar1";
  if (sampling && !NUM.test(book)) return null;
  if (!supportedPaper(mode,paper)) return null;
  if (mode === "word1") {
    const range = RANGE.exec(unit);
    if (!WORD_UNIT.test(unit) && !(range && Number(range[1]) <= Number(range[2]))) return null;
  } else if (mode === "grammar1" ? !NUM.test(unit) : !FIXED_UNIT.test(unit)) return null;
  if (sampling) {
    const m = SAMPLE.exec(option);
    if (!m) return null;
    const [,n,order,direction,seed] = m;
    if ((mode === "word1" && (landscapePaper(paper) ? Number(n) !== 100 : Number(n) > 50)) ||
        Number(n) > 100 || Number(seed) > 2147483647 ||
        (mode === "word1" ? direction === "X" : direction !== "X")) return null;
    return {count:Number(n), order:order === "R" ? "random" : "seq",
      direction:direction === "M" ? "meaning" : direction === "S" ? "spell" : null, seed:Number(seed)};
  }
  if (mode === "reading1") return /^[TH]$/.test(option) ? {showTitle:option === "T"} : null;
  return option === "-" ? {} : null;
}

export function decodeWorksPrintQR(input) {
  if (typeof input !== "string" || input.length > 112) return null;
  // Some keyboard-wedge readers deliver apostrophes instead of colons on Japanese Macs.
  if (!/^WTEST[12][:'’‘]/.test(input)) return null;
  const raw = input.replace(/['’‘]/g,":");
  if (!/^[A-Z0-9:-]+$/.test(raw)) return null;
  const fields = raw.split(":");
  if (fields.length !== 10) return null;
  const [version,code,book,unit,paper,sides,answers,answerPaper,color,option] = fields;
  const answerOnly=version==="WTEST2";
  if (answerOnly ? (answers!=="2" || paper!==answerPaper) : !/^[01]$/.test(answers)) return null;
  const mode = MODES[code];
  if (!mode || !["S","DL","DS"].includes(sides) || color !== "BW") return null;
  const extra = modeFields(mode,book,unit,paper,option);
  if (!extra) return null;
  if (mode === "word1" && landscapePaper(paper) && sides !== "S") return null;
  if (answers === "0" ? answerPaper !== "N" : !supportedPaper(mode,answerPaper)) return null;
  if (mode === "word1" && answers === "1" && paper !== answerPaper) return null;
  return Object.freeze({raw,mode,book:book.toLowerCase(),unit,paper,sides,withAnswer:answers!=="0",answerOnly,answerPaper:answers!=="0"?answerPaper:null,color,...extra});
}

export function encodeWorksPrintQR(config) {
  if (!Object.hasOwn(MODE_CODES,config.mode)) return null;
  const {mode, count, order, direction, seed, showTitle} = config;
  const book=String(config.book ?? "").toUpperCase(),unit=String(config.unit ?? "").toUpperCase();
  let option="-";
  if (mode === "word1" || mode === "grammar1") {
    if (!Number.isInteger(count) || !["seq","random"].includes(order) ||
        (mode === "word1" && !["spell","meaning"].includes(direction))) return null;
    option = [count,order === "random" ? "R" : "S",
      mode === "word1" ? direction === "meaning" ? "M" : "S" : "X",seed].join("-");
  } else if (mode === "reading1") {
    option = showTitle ? "T" : "H";
  }
  return decodeWorksPrintQR([config.answerOnly ? "WTEST2":"WTEST1",MODE_CODES[mode],book,unit,config.paper,config.sides,
    config.answerOnly ? "2" : config.withAnswer ? "1":"0",(config.answerOnly||config.withAnswer) ? config.answerPaper : "N","BW",option].join(":"))?.raw ?? null;
}

export const sideLabels = Object.freeze({S:"片面",DL:"両面・長辺とじ",DS:"両面・短辺とじ"});
export const paperLabels = Object.freeze({A4P:"A4縦",B5P:"B5縦",A4L:"A4横（縮小）",A3L:"A3横"});
export const qrPreviewPath = "/print/?qr=1";
export const previewLink = (raw, part) => qrPreviewPath + "#job=" + encodeURIComponent(raw) + (["Q","A"].includes(part) ? "&part=" + part : "");
