import {
  devoice, isConsonant, isFront, isLong, isNasal, isObstruent, isStop, isVowel, legalCoda, lengthen, shorten, stressed, tidy, vowelsIn,
  type Phone, type Stress, type Word,
} from "./tongue-phones";

type Env = (w: Word, i: number, stress: number) => boolean;

/** A sound law. It sees one sound and its surroundings, never which word it is in, so it cannot make exceptions. */
export interface Rule {
  id: string;
  note: string;
  weight: number;
  /** Replacement for the sound at `i`, one character per phoneme, or undefined to leave it alone. */
  at: (w: Word, i: number, stress: number) => string | undefined;
}

const law = (id: string, weight: number, note: string, at: Rule["at"]): Rule => ({ id, note, weight, at });

/** Moves a whole series at once: each sound in `from` becomes its counterpart in `to`, with "-" for silence. */
function shift(id: string, weight: number, note: string, from: string, to: string, env: Env = () => true): Rule {
  const targets = to.split(" "), map = new Map(from.split(" ").map((p, k) => [p, targets[k] === "-" ? "" : targets[k]]));
  return law(id, weight, note, (w, i, s) => map.has(w[i]) && env(w, i, s) ? map.get(w[i]) : undefined);
}

const initial: Env = (_, i) => i === 0;
const final: Env = (w, i) => i === w.length - 1;
const between: Env = (w, i) => isVowel(w[i - 1]) && isVowel(w[i + 1]);
const coda: Env = (w, i) => isVowel(w[i - 1]) && !isVowel(w[i + 1]);
const beforeFront: Env = (w, i) => isFront(w[i + 1]);
const beforeHigh: Env = (w, i) => w[i + 1] !== undefined && "iīj".includes(w[i + 1]);
const notAfterHiss: Env = (w, i) => !(w[i - 1] !== undefined && "sʃfx".includes(w[i - 1]));
const inStress: Env = (_, i, s) => i === s;
const offStress: Env = (_, i, s) => i !== s;
const roomy: Env = (w) => w.length >= 4 && vowelsIn(w) >= 2;
const both = (...envs: Env[]): Env => (w, i, s) => envs.every((e) => e(w, i, s));

const nextVowel = (w: Word, i: number) => w.find((p, k) => k > i && isVowel(p));
const beforeHighSyllable: Env = (w, i) => { const v = nextVowel(w, i); return v !== undefined && "iī".includes(v); };
const wedged: Env = (w, i) => isConsonant(w[i - 1]) && isVowel(w[i - 2]) && isConsonant(w[i + 1]) && isVowel(w[i + 2]);
const vowelDropsCleanly: Env = (w, i) => final(w, i, 0) && legalCoda(w.slice(w.slice(0, i).findLastIndex(isVowel) + 1, i)) && isConsonant(w[i - 1]);

export const RULES: readonly Rule[] = [
  // Consonants weaken
  shift("lenition", 5, "p, t, k softened to b, d, g between vowels", "p t k", "b d g", between),
  shift("spirantisation", 4, "b, d, g loosened to v, dh, gh between vowels", "b d g", "v ð ɣ", between),
  shift("p>f", 4, "p became f at the start of words", "p", "f", initial),
  shift("t>th", 2, "t became th at the start of words", "t", "θ", both(initial, (w, i) => isVowel(w[i + 1]))),
  shift("k>kh", 3, "k became kh at the start of words", "k", "x", both(initial, (w, i) => isVowel(w[i + 1]))),
  shift("stops-open", 2, "p, t, k opened to f, th, kh after vowels", "p t k", "f θ x", coda),
  shift("kh>h", 4, "kh faded to h", "x", "h", (w, i) => isVowel(w[i + 1])),
  shift("h-loss", 3, "h fell silent", "h", "-", (w, i) => i === 0 || between(w, i, 0)),
  shift("gh-loss", 4, "gh melted away between vowels", "ɣ", "-", between),
  shift("dh-loss", 3, "dh melted away between vowels", "ð", "-", between),
  shift("s>h", 2, "s became h at the start of words before a vowel", "s", "h", both(initial, (w, i) => isVowel(w[i + 1]))),
  shift("debuccal-f", 2, "f became h at the start of words", "f", "h", both(initial, (w, i) => isVowel(w[i + 1]))),
  shift("q>k", 3, "q moved forward to k", "q", "k"),
  shift("q>glottal", 2, "q became a catch in the throat, then nothing", "q", "ʔ", between),
  shift("kw>p", 3, "kw became p", "Q", "p"),
  shift("kw>k", 3, "kw lost its rounding and became k", "Q", "k"),
  shift("v>w", 2, "v relaxed to w", "v", "w", (w, i) => isVowel(w[i + 1]) && !isConsonant(w[i - 1])),
  shift("w>v", 4, "w tightened to v, except after p, t, k and their kin", "w", "v", (w, i) => isVowel(w[i + 1]) && !isStop(w[i - 1])),
  shift("rhotacism", 4, "s and z became r between vowels", "s z", "r r", between),
  shift("s-voicing", 3, "s became z between vowels", "s", "z", between),
  shift("l>r", 2, "l became r between vowels", "l", "r", between),
  shift("r>l", 2, "r became l at the start of words", "r", "l", initial),
  shift("l-vocal", 3, "l darkened to u after a vowel, before a consonant or a pause", "l", "w", both(coda, (w, i) => !"uū".includes(w[i - 1]) && w[i + 1] !== "l")),
  shift("tl>t", 3, "tl lost its hiss of l", "ƛ", "t"),
  shift("lh>l", 3, "breathy lh became plain l", "ɬ", "l"),

  // Consonants harden
  shift("hardening", 2, "b, d, g hardened to p, t, k at the start of words", "b d g", "p t k", initial),
  law("final-devoicing", 5, "voiced sounds lost their voice at the end of words", (w, i) => final(w, i, 0) && devoice(w[i]) !== w[i] ? devoice(w[i]) : undefined),
  shift("th>t", 4, "th and dh hardened to t and d", "θ ð", "t d"),
  shift("th>s", 2, "th and dh became s and z", "θ ð", "s z"),
  shift("th>f", 1, "th became f", "θ", "f"),
  shift("v>b", 2, "v became b at the start of words", "v", "b", both(initial, (w, i) => isVowel(w[i + 1]))),
  shift("j>dj", 2, "y sharpened to j at the start of words", "j", "ʤ", initial),
  shift("w>gw", 1, "w gained a g at the start of words", "w", "gw", both(initial, (w, i) => "aeiāēī".includes(w[i + 1] ?? "-"))),

  // The tongue moves towards the palate, or away
  shift("palatal-k", 5, "k and g became ch and j before e and i", "k g", "ʧ ʤ", both(beforeFront, notAfterHiss)),
  shift("palatal-k-s", 2, "k became ts before e and i", "k", "ʦ", both(beforeFront, notAfterHiss)),
  shift("palatal-t", 3, "t and d became ch and j before i", "t d", "ʧ ʤ", both(beforeHigh, notAfterHiss)),
  shift("assibilation", 2, "t became s before i", "t", "s", both(beforeHigh, notAfterHiss)),
  shift("palatal-s", 4, "s and z became sh and zh before i", "s z", "ʃ ʒ", beforeHigh),
  shift("palatal-n", 2, "n became ny before i", "n", "ɲ", both(beforeHigh, (w, i) => isVowel(w[i + 1]))),
  shift("hush", 2, "s became sh before a consonant", "s", "ʃ", (w, i) => isObstruent(w[i + 1])),
  shift("ch>sh", 3, "ch and j softened to sh and zh", "ʧ ʤ", "ʃ ʒ"),
  shift("ch>ts", 2, "ch became ts", "ʧ", "ʦ"),
  shift("ts>s", 3, "ts softened to s", "ʦ", "s"),
  shift("sh>s", 2, "sh and zh became s and z", "ʃ ʒ", "s z"),
  shift("sh>kh", 1, "sh drew back to kh", "ʃ", "x", (w, i) => isVowel(w[i + 1]) && !beforeFront(w, i, 0)),
  shift("zh>j", 2, "zh relaxed to y", "ʒ", "j"),

  // Clusters and nasals
  law("cluster-melt", 4, "a stop before another stop was swallowed, doubling the second", (w, i) => isVowel(w[i - 1]) && isStop(w[i]) && isStop(w[i + 1]) && w[i] !== w[i + 1] && isVowel(w[i + 2]) ? w[i + 1] : undefined),
  law("degemination", 3, "doubled consonants became single", (w, i) => isConsonant(w[i]) && w[i] === w[i + 1] ? "" : undefined),
  shift("nasal-stop", 3, "mb and nd simplified to m and n", "b d", "- -", (w, i) => isNasal(w[i - 1]) && (i > 1) && (w[i + 1] === undefined || isVowel(w[i + 1]))),
  shift("nasal-voicing", 3, "p, t, k became b, d, g after n and m", "p t k", "b d g", (w, i) => isNasal(w[i - 1])),
  shift("final-m", 3, "m became n at the end of words", "m", "n", final),
  shift("final-n-loss", 2, "n fell silent at the end of longer words", "n ŋ", "- -", both(final, roomy)),
  shift("final-s-loss", 2, "s fell silent at the end of longer words", "s", "-", both(final, roomy, (w, i) => isVowel(w[i - 1]))),
  law("prothesis", 3, "a helping vowel grew before s and a consonant at the start of words", (w, i) => i === 0 && w[0] === "s" && isConsonant(w[1]) ? "es" : undefined),
  law("anaptyxis", 2, "a vowel crept in between a consonant and r or l at the start of words", (w, i) => i === 0 && isStop(w[0]) && (w[1] === "r" || w[1] === "l") && isVowel(w[2]) ? w[0] + shorten(w[2]) : undefined),
  shift("melted-l", 2, "l after p, k, f melted to y", "l", "j", (w, i) => i === 1 && "pkfbg".includes(w[0])),
  shift("s-cluster", 2, "s was lost before l, m, n and w at the start of words", "s", "-", both(initial, (w, i) => "lmnw".includes(w[i + 1] ?? "-"))),

  // Vowels drift
  shift("long-raise", 4, "long e and o rose to long i and u", "ē ō", "ī ū"),
  shift("long-a-round", 3, "long a rounded to long o", "ā", "ō"),
  shift("long-a-front", 2, "long a moved forward to long e", "ā", "ē"),
  shift("long-break", 3, "long i and u broke into ai and au under stress", "ī ū", "aj aw", both(inStress, (w, i) => !isVowel(w[i + 1]) && !isVowel(w[i - 1]))),
  law("shortening", 3, "long vowels became short away from the stress", (w, i, s) => isLong(w[i]) && i !== s ? shorten(w[i]) : undefined),
  law("lengthening", 3, "stressed vowels grew long before a single consonant", (w, i, s) => i === s && lengthen(w[i]) !== w[i] && isConsonant(w[i + 1]) && isVowel(w[i + 2]) ? lengthen(w[i]) : undefined),
  shift("metaphony", 5, "a, o, u moved forward to e, ö, ü when i followed in the next syllable", "a o u ā ō ū", "e ø y ē ø y", beforeHighSyllable),
  shift("a>o", 2, "stressed a rounded to o", "a", "o", inStress),
  shift("a>e", 2, "a moved forward to e before a single consonant", "a", "e", (w, i) => isConsonant(w[i + 1]) && isVowel(w[i + 2])),
  shift("e>a", 1, "e opened to a before r", "e", "a", (w, i) => w[i + 1] === "r"),
  shift("o>a", 2, "unstressed o opened to a", "o", "a", offStress),
  shift("mid-raise", 3, "unstressed e and o rose to i and u", "e o", "i u", offStress),
  shift("high-lower", 3, "short i and u opened to e and o under stress", "i u", "e o", both(inStress, (w, i) => !isVowel(w[i + 1]) && !isVowel(w[i - 1]))),
  shift("nasal-raise", 2, "e and o rose to i and u before n and m", "e o", "i u", (w, i) => isNasal(w[i + 1])),
  shift("breaking", 3, "stressed e and o broke into ie and uo", "e o", "je wo", both(inStress, (w, i) => isConsonant(w[i + 1]) && !"jw".includes(w[i + 1]) && (i === 0 || (isConsonant(w[i - 1]) && !isConsonant(w[i - 2]) && !"jwrlʎɲŋʧʤʃʒxɣθðqʦ".includes(w[i - 1]))))),
  shift("u-front", 1, "stressed u moved forward to ü", "u ū", "y y", inStress),
  shift("unround", 4, "ü and ö lost their rounding and became i and e", "y ø", "i e"),
  law("smoothing", 3, "ai and au smoothed to long e and o", (w, i) => {
    if (w[i] === "a" && !isVowel(w[i + 2]) && (w[i + 1] === "j" || w[i + 1] === "w")) return w[i + 1] === "j" ? "ē" : "ō";
    return (w[i] === "j" || w[i] === "w") && w[i - 1] === "a" && !isVowel(w[i + 1]) ? "" : undefined;
  }),

  // Words shorten
  law("apocope", 5, "short final vowels fell silent, except in the shortest words", (w, i, s) => isVowel(w[i]) && !isLong(w[i]) && i !== s && roomy(w, i, s) && vowelDropsCleanly(w, i, s) ? "" : undefined),
  law("high-apocope", 3, "final i and u fell silent, except in the shortest words", (w, i, s) => "iu".includes(w[i]) && i !== s && roomy(w, i, s) && vowelDropsCleanly(w, i, s) ? "" : undefined),
  law("syncope", 4, "the vowel after the stressed syllable dropped out", (w, i, s) => isVowel(w[i]) && i > s && !w.slice(s + 1, i).some(isVowel) && wedged(w, i, s) ? "" : undefined),
  law("pretonic-loss", 3, "the vowel before the stressed syllable dropped out", (w, i, s) => isVowel(w[i]) && i < s && !w.slice(i + 1, s).some(isVowel) && wedged(w, i, s) ? "" : undefined),
  law("aphaeresis", 2, "long words lost an unstressed opening vowel", (w, i, s) => i === 0 && i !== s && isVowel(w[0]) && vowelsIn(w) >= 3 && isConsonant(w[1]) && isVowel(w[2]) ? "" : undefined),
  shift("final-a>e", 3, "final a weakened to e", "a", "e", both(final, offStress)),
  shift("final-o>u", 2, "final o narrowed to u", "o", "u", both(final, offStress)),
];

const byId = new Map(RULES.map((r) => [r.id, r]));
export const ruleById = (id: string): Rule => byId.get(id)!;

/** Runs one sound law over a word, all positions at once. */
export function applyRule(rule: Rule, w: Word, habit: Stress): Word {
  const s = stressed(w, habit), changes = w.map((_, i) => rule.at(w, i, s));
  if (changes.every((c) => c === undefined)) return w;
  return tidy(w.flatMap((p, i): Phone[] => changes[i] === undefined ? [p] : [...changes[i]!]));
}
