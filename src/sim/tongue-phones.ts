/** One phoneme, always a single character: ʦ ʧ ʤ are affricates, Q is a rounded k, ƛ a lateral affricate, ā a long vowel. */
export type Phone = string;
export type Word = readonly Phone[];
export type Stress = "first" | "penult" | "last";
/** Letters for each phoneme; the key "k+" is k before a front vowel. */
export type Spelling = Record<string, string>;

const LONG: Record<Phone, Phone> = { a: "ā", e: "ē", i: "ī", o: "ō", u: "ū" };
const SHORT: Record<Phone, Phone> = { ā: "a", ē: "e", ī: "i", ō: "o", ū: "u" };
const VOICED: Record<Phone, Phone> = { p: "b", t: "d", k: "g", f: "v", θ: "ð", s: "z", ʃ: "ʒ", x: "ɣ", ʧ: "ʤ" };
const VOICELESS: Record<Phone, Phone> = Object.fromEntries(Object.entries(VOICED).map(([a, b]) => [b, a]));
const HOMORGANIC: Record<Phone, string> = { m: "pbf", n: "tdkgqszʃʒʦʧʤθðxɣ", ŋ: "kgqx", ɲ: "ʧʤ" };

const members = (all: string) => { const set = new Set(all); return (p: Phone | undefined) => p !== undefined && set.has(p); };
export const isVowel = members("aeiouyøæəāēīōū");
export const isFront = members("eiyøæēīj");
export const isLong = members("āēīōū");
export const isNasal = members("mnɲŋ");
export const isStop = members("pbtdkgqQʔ");
export const isSibilant = members("szʃʒʦʧʤ");
export const isObstruent = members("pbtdkgqQʔʦʧʤƛfvθðszʃʒxɣhɬ");
const isLiquid = members("lrʎ"), isGlide = members("jw");
export const isConsonant = (p: Phone | undefined) => p !== undefined && !isVowel(p);

export const lengthen = (p: Phone) => LONG[p] ?? p;
export const shorten = (p: Phone) => SHORT[p] ?? p;
export const devoice = (p: Phone) => VOICELESS[p] ?? p;
export const vowelsIn = (w: Word) => w.reduce((n, p) => n + (isVowel(p) ? 1 : 0), 0);

/** Position of the stressed vowel. */
export function stressed(w: Word, habit: Stress): number {
  if (habit === "first") return w.findIndex(isVowel);
  const last = w.findLastIndex(isVowel);
  if (habit === "last") return last;
  const before = w.slice(0, last).findLastIndex(isVowel);
  return before < 0 ? last : before;
}

const NO_ONSET = new Set(["tl", "dl", "sr", "zr", "θl", "ðl", "ʃr", "ʒr", "bw", "pw", "fw", "vw", "rj"]);
export function legalOnset(c: Word): boolean {
  if (c.length < 2) return true;
  const [a, b] = c;
  if (c.length === 3) return a === "s" && "ptk".includes(b) && (isLiquid(c[2]) || isGlide(c[2]));
  if (c.length > 3 || NO_ONSET.has(a + b)) return false;
  if ("sʃ".includes(a)) return "ptkmnlwvj".includes(b);
  if (a === "z") return "dbgvmlj".includes(b);
  if ("mn".includes(a)) return b === "j" || (a === "m" ? b === "b" : "dzg".includes(b));
  if ("lv".includes(a)) return b === "j" || (a === "v" && isLiquid(b));
  return "pbtdkgfθxqɣ".includes(a) && ("lrjw".includes(b) || (b === "v" && "tdkg".includes(a)));
}

export function legalCoda(c: Word): boolean {
  const rest = isGlide(c[0]) ? c.slice(1) : c;
  if (rest.length < 2) return !isGlide(rest[0]) || c.length === 1;
  const [a, b] = rest;
  if (rest.length > 2) return false;
  if (a === "r") return isObstruent(b) && b !== "h" || isNasal(b);
  if (a === "l") return isObstruent(b) && b !== "h" || b === "m";
  if (isNasal(a)) return HOMORGANIC[a].includes(b) && !"zðɣvʒ".includes(b);
  return ("sʃfx".includes(a) && b === "t") || ("sʃ".includes(a) && b === "k") || ("pk".includes(a) && "ts".includes(b));
}

function legalMedial(c: Word): boolean {
  if (c.length < 2) return true;
  if (c.length > (isGlide(c[0]) ? 4 : 3)) return false;
  if (c.length === 2) return !(isSibilant(c[0]) && isSibilant(c[1]) && c[0] !== c[1]) && !("ʦʧʤƛ".includes(c[0]) && isObstruent(c[1]));
  if (c.some((p, i) => p === c[i + 1]) || !c.some(isObstruent)) return false;
  return c.some((_, i) => i > 0 && legalCoda(c.slice(0, i)) && legalOnset(c.slice(i)));
}

/** Local adjustments that speakers make without noticing: assimilation, contact of like vowels, stray h. */
function settleOnce(w: Word): Phone[] {
  const out: Phone[] = [];
  for (let i = 0; i < w.length; i++) {
    const p = w[i], prev = out.at(-1), next = w[i + 1];
    if (isVowel(p) && isVowel(prev)) {
      if (shorten(p) === shorten(prev!)) { out[out.length - 1] = lengthen(shorten(p)); continue; }
      if (prev === "ə") { out[out.length - 1] = p; continue; }
      if (p === "ə" || isVowel(out.at(-2))) continue;
    }
    if ((p === "h" || p === "ʔ") && (isConsonant(prev) || isConsonant(next) || next === undefined)) continue;
    if (p === "j" && !isVowel(next) && shorten(prev ?? "") === "i") { out[out.length - 1] = "ī"; continue; }
    if (p === "w" && !isVowel(next) && shorten(prev ?? "") === "u") { out[out.length - 1] = "ū"; continue; }
    if (isGlide(p) && isConsonant(prev) && (p === "j" ? "iīyj" : "uūw").includes(next ?? "-")) continue;
    if (isGlide(p) && isConsonant(prev) && !isVowel(next)) continue;
    if (p === "ŋ" && isConsonant(next)) { out.push("pb".includes(next) ? "m" : "n"); continue; }
    if (p === "n" && next !== undefined && "pb".includes(next)) { out.push("m"); continue; }
    if (p === "m" && next !== undefined && "tdkgqʧʤʦ".includes(next)) { out.push("n"); continue; }
    if ("θð".includes(p) && (isObstruent(prev) || isObstruent(next))) { out.push(p === "θ" ? "t" : "d"); continue; }
    if (p === "ɣ" && isConsonant(next)) { out.push("g"); continue; }
    if (isObstruent(p) && next !== undefined && isObstruent(next) && next !== "v") {
      const agreed = VOICELESS[next] ? VOICED[p] ?? p : devoice(p);
      if (agreed === next && !isVowel(prev)) continue;
      if ((agreed === "t" || agreed === "d") && "ʦʧʤθð".includes(next)) continue;
      out.push(agreed);
      continue;
    }
    if (p === prev && isConsonant(next)) continue;
    out.push(p);
  }
  while (out.length > 1 && out[0] === out[1]) out.shift();
  while (out.length > 1 && out.at(-1) === out.at(-2)) out.pop();
  return out;
}

function mendCluster(w: Word): Word {
  for (let i = 0; i < w.length; i++) {
    if (isVowel(w[i])) continue;
    let end = i;
    while (end < w.length && !isVowel(w[end])) end++;
    const run = w.slice(i, end), first = i === 0, last = end === w.length;
    if (first && last) return w;
    if (first && !legalOnset(run)) return w.slice(1);
    if (last && !legalCoda(run)) {
      const tail = run.at(-1)!;
      return isObstruent(tail) || isGlide(tail) ? w.slice(0, -1) : [...w.slice(0, -1), "e", tail];
    }
    if (!first && !last && !legalMedial(run)) return run.length === 2 ? w.toSpliced(i, 1) : w.toSpliced(i + 1, 1);
    i = end;
  }
  return w;
}

/** Brings any phoneme sequence to something a mouth can say. A pure function of the word, so sound laws stay regular. */
export function tidy(word: Word): Word {
  let w = word;
  for (let pass = 0; pass < 12; pass++) {
    const next = mendCluster(settleOnce(w));
    if (next.length === w.length && next.every((p, i) => p === w[i])) return next;
    w = next;
  }
  return w;
}

/** Sets two elements side by side, with the linking vowel only where their consonants would clash. */
export function join(a: Word, b: Word, link: Phone): Word {
  if (!a.length || !b.length) return a.length ? a : b;
  const last = a.at(-1)!, first = b[0];
  if (isVowel(last) && isVowel(first)) {
    if (vowelsIn(a) > 1) return tidy([...a.slice(0, -1), ...b]);
    return tidy([...a, isFront(last) ? "j" : "w", ...b]);
  }
  if (isVowel(last) || isVowel(first)) return tidy([...a, ...b]);
  const run = [...a.slice(a.findLastIndex(isVowel) + 1), ...b.slice(0, b.findIndex(isVowel))];
  const smooth = run.length === 2 ? !isObstruent(run[0]) || run[0] === "s" || isLiquid(run[1]) : run.length === 3 && legalMedial(run) && !isObstruent(run[0]);
  return tidy(smooth ? [...a, ...b] : [...a, link, ...b]);
}

/** Stem up to the coda of its first syllable, as in English "Chris" from "Christopher"; without the coda where syllables stay open. */
export function clip(w: Word, open = false): Word {
  const v = w.findIndex(isVowel), end = w.findIndex((p, i) => i > v && isVowel(p));
  if (end < 0) return w;
  return tidy(w.slice(0, (end === v + 1 ? end : v) + (open ? 1 : 2)));
}

/** Nearest neighbours of each sound, tried in order when a borrowing language lacks it. */
const NEIGHBOURS: Record<Phone, string> = {
  p: "bf", b: "pv", t: "dθs", d: "tð", k: "gqx", g: "kɣ", q: "kx", Q: "kp", ʔ: "h", ʦ: "sʧt", ʧ: "ʃʦtk", ʤ: "ʧʒdj", ƛ: "tʧl",
  f: "phv", v: "wbf", θ: "tsf", ð: "dzv", s: "ʃʦzh", z: "sʤd", ʃ: "sʧx", ʒ: "ʃzʤ", x: "hkq", ɣ: "gxk", h: "xkʔ", ɬ: "lʃs",
  m: "nb", n: "mŋ", ɲ: "nŋ", ŋ: "nɲ", l: "rʎn", ʎ: "lj", r: "lnd", j: "iʤɲ", w: "vgu",
  a: "oəæ", e: "iəæa", i: "ey", o: "ua", u: "oy", y: "iu", ø: "eoy", æ: "ea", ə: "eai", ā: "ao", ē: "eī", ī: "iē", ō: "oū", ū: "uō",
};

export function nearest(p: Phone, inventory: ReadonlySet<Phone>): Phone {
  if (inventory.has(p)) return p;
  const direct = [...NEIGHBOURS[p]].find((q) => inventory.has(q));
  return direct ?? [...NEIGHBOURS[p]].flatMap((q) => [...NEIGHBOURS[q]]).find((q) => inventory.has(q)) ?? p;
}

export const PLAIN_SPELLING: Spelling = {
  p: "p", b: "b", t: "t", d: "d", k: "k", "k+": "k", g: "g", q: "q", Q: "kw", ʔ: "", ʦ: "ts", ʧ: "ch", ʤ: "j", ƛ: "tl",
  f: "f", v: "v", θ: "th", ð: "dh", s: "s", z: "z", ʃ: "sh", ʒ: "zh", x: "kh", ɣ: "gh", h: "h", ɬ: "lh",
  m: "m", n: "n", ɲ: "ny", ŋ: "ng", l: "l", ʎ: "ly", r: "r", j: "y", w: "w",
  a: "a", e: "e", i: "i", o: "o", u: "u", y: "ü", ø: "ö", æ: "ae", ə: "e", ā: "a", ē: "e", ī: "i", ō: "o", ū: "u",
};

/** Other ways of writing a sound that a new literary standard may adopt. */
export const RESPELLINGS: Record<Phone, readonly string[]> = {
  ʃ: ["sh", "š", "ş"], ʧ: ["ch", "č", "ç"], ʒ: ["zh", "ž"], ʤ: ["j", "dj"], ʦ: ["ts", "tz"], x: ["kh", "ch"], ɲ: ["ny", "ñ", "gn"],
  ʎ: ["ly", "lh"], Q: ["kw", "qu"], y: ["ü", "y"], ø: ["ö", "ø", "eu"], æ: ["ae", "ä"], ɬ: ["lh", "hl"],
};

/** Gives every sound its own letters; the later of two claimants falls back to its plain digraph. */
export function distinctSpelling(s: Spelling): Spelling {
  const taken = new Set<string>(), out: Spelling = {};
  for (const [p, letters] of Object.entries(s)) {
    const shared = p === "k+" || p === "ʔ" || p === "ə" || isLong(p), clash = !shared && taken.has(letters);
    out[p] = clash ? PLAIN_SPELLING[p] : letters;
    if (!shared) taken.add(out[p]);
  }
  return out;
}

export function spell(w: Word, s: Spelling): string {
  let text = "";
  w.forEach((p, i) => {
    const prev = w[i - 1], next = w[i + 1];
    if (isVowel(prev) && !isVowel(next) && isGlide(p)) { text += p === "j" ? "i" : "u"; return; }
    if (p === "ʔ") { text += isVowel(prev) && isVowel(next) ? s[p] : ""; return; }
    if (p === "ŋ" && isVowel(next) && s[p] === "ng" && i === 0) { text += "ng"; return; }
    if (p === prev && s[p].length > 1) return;
    text += p === "k" && isFront(next) && next !== "j" ? s["k+"] : s[p];
  });
  return text.replace(/(.)\1\1+/g, "$1$1").replace(/^./, (c) => c.toLocaleUpperCase("en"));
}

const IPA: Record<Phone, string> = { ʦ: "ts", ʧ: "tʃ", ʤ: "dʒ", Q: "kʷ", ƛ: "tɬ", ā: "aː", ē: "eː", ī: "iː", ō: "oː", ū: "uː" };
export const ipa = (w: Word) => w.map((p) => IPA[p] ?? p).join("");
