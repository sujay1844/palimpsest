import type { Rng } from "../core/rng";
import { distinctSpelling, isFront, isVowel, PLAIN_SPELLING, tidy, type Phone, type Spelling, type Stress, type Word } from "./tongue-phones";

/** Weighted choices written as "kr3": the cluster kr with weight 3. "_" is nothing. */
type Bag = readonly { phones: Phone[]; weight: number }[];
const bag = (s: string): Bag => s.split(" ").map((t) => {
  const [, phones, weight] = /^(\D+)(\d+)$/.exec(t)!;
  return { phones: phones === "_" ? [] : [...phones], weight: +weight };
});

/** A sound type that real language families cluster around. Each root language is a perturbed copy of one. */
interface SoundType {
  onsets: Bag;
  /** Clusters allowed only inside words. */
  inner: Bag;
  vowels: Bag;
  codas: Bag;
  finals: Bag;
  /** Weights of one, two and three syllables. */
  syllables: readonly [number, number, number];
  stress: readonly Stress[];
  harmony?: boolean;
  spelling: Spelling;
  endings: string;
}

const MACRON = { ā: "ā", ē: "ē", ī: "ī", ō: "ō", ū: "ū" }, ACUTE = { ā: "á", ē: "é", ī: "í", ō: "ó", ū: "ú" };
const HAT = { ā: "â", ē: "ê", ī: "î", ō: "ô", ū: "û" }, DOUBLE = { ā: "aa", ē: "ee", ī: "ii", ō: "oo", ū: "uu" };

const TYPES: readonly SoundType[] = [
  { // Liquid, open and vowel-rich
    onsets: bag("_9 l9 r6 m6 n8 v5 s6 t6 k3 f2 h3 j3"), inner: bag("l3 n2 nd3 lm1 ld2 r2"), vowels: bag("a11 e9 i8 o5 u3 ā2 ē2 ī1 aj2"),
    codas: bag("_16 n3 l3 r3 s1"), finals: bag("_9 n5 l4 r3 s2"), syllables: [1, 8, 2], stress: ["penult"],
    spelling: ACUTE, endings: "ea en iel ar ion ane il ora",
  },
  { // Back fricatives, three vowels
    onsets: bag("k6 q5 x5 ʃ5 s4 z4 t5 d4 b5 m5 n5 r5 h4 ɣ2 g3 l2 ʤ2"), inner: bag("rq1 lk1"), vowels: bag("a14 i7 u7 ā5 ī3 ū3"),
    codas: bag("_9 r4 l3 m2 n3 ʃ2 x2 b2 s2 q1"), finals: bag("_2 r5 l4 m4 n4 ʃ4 x3 b4 d4 q3 t3 z2 rd1 lq1"), syllables: [3, 8, 0], stress: ["last"],
    spelling: { ...HAT, ʔ: "'" }, endings: "at īn ān ūr ī ija ūt aʃ",
  },
  { // Consonant clusters, hushing sounds
    onsets: bag("v5 z4 d5 t4 k5 g4 b5 p4 m5 n5 s4 r5 l5 j2 ʧ3 ʃ3 ʒ2 st3 sv2 zd1 dr3 tr3 kr4 gr3 br3 pr3 vl3 sl3 kl2 gl3 zv1 x2"), inner: bag("tv1 dn2 zn1 bn1 sk2"),
    vowels: bag("a9 e8 i7 o9 u6"), codas: bag("_10 r3 l2 n2 s2 ʃ1"), finals: bag("_3 v4 k4 n5 r4 l4 t3 ʧ3 ʃ3 m3 st2 rn2 d3 rk1 ts1"),
    syllables: [6, 6, 0], stress: ["first"], spelling: { ʃ: "š", ʧ: "č", ʒ: "ž", ʦ: "c", j: "j", x: "ch", ʤ: "dž", ɲ: "ň" }, endings: "ov in ik ava na ka ets ani",
  },
  { // Prenasalised stops, every syllable open
    onsets: bag("m6 b6 k6 t5 l6 w4 j3 s4 z4 n5 ʧ2 ʤ2 g3 d3 p2 mb1 nd1 r2 v1"), inner: bag("mb5 nd5 ng5 nz3 nʤ2 mw2 kw2"), vowels: bag("a12 e6 i7 o7 u8"),
    codas: bag("_1"), finals: bag("_1"), syllables: [1, 9, 2], stress: ["penult"], spelling: {}, endings: "eni ali ela umba ani oro izi awe",
  },
  { // Breathy laterals, soft th and dh
    onsets: bag("g4 k6 b4 d4 t4 p3 l5 r5 m5 n5 h3 ɬ3 θ3 w3 s3 gl2 gr2 br3 dr2 kr2 tr2 kl2 gw3"), inner: bag("ð3 v3 nw1 rw1 rv1"), vowels: bag("a8 e9 i7 o7 u2 aj3 ej2 aw2"),
    codas: bag("_10 n3 r4 l3 s1"), finals: bag("_1 n6 r5 l5 θ4 ð3 s3 x3 v2 nt1 rn2 lt1 rθ1 m2"), syllables: [6, 6, 0], stress: ["penult", "first"],
    spelling: { k: "c", "k+": "k", x: "ch", ʧ: "tj", ɬ: "ll", y: "y", j: "i", v: "f", f: "ff" }, endings: "an el on wen os in ion eð",
  },
  { // Vowel harmony, rounded front vowels
    onsets: bag("_4 k6 q3 t6 d5 b6 ʧ4 s5 ʃ2 j5 m4 n2 g3"), inner: bag("l3 r4 z3 ɣ2 lt1 rk1"), vowels: bag("a10 e6 i5 o5 u5 ø3 y3"),
    codas: bag("_8 r4 l4 n3 m2 k1 ʃ1"), finals: bag("_2 r5 l5 n5 k4 t3 ʃ3 z3 m3 rt1 lk1 p1"), syllables: [5, 8, 0], stress: ["last"], harmony: true,
    spelling: { ʧ: "ç", ʃ: "ş", ø: "ö", y: "ü", ɣ: "gh" }, endings: "ar an lik i un kent daʃ iz",
  },
  { // Lateral affricates, clipped vowels
    onsets: bag("_4 t5 ƛ4 ʧ4 k6 Q2 p4 m5 n4 s2 ʃ5 ʦ3 w2 j2 h2"), inner: bag("l3 kʧ1 kt1 nk1 ʃk1"), vowels: bag("a10 e6 i7 o6"),
    codas: bag("_9 k3 n4 l3 s1 ʃ1"), finals: bag("_4 k3 n4 l4 ʦ2 ʃ3 ƛ3"), syllables: [2, 9, 1], stress: ["penult"],
    spelling: { k: "c", "k+": "qu", Q: "cu", ʃ: "x", ʦ: "tz", w: "hu", x: "j", ʤ: "dj" }, endings: "an ko ek alko in ma ʃa ika",
  },
  { // Short stressed roots, heavy codas
    onsets: bag("_2 h6 s4 st3 sk3 str1 sv2 v5 f4 t4 θ3 b5 d4 g4 k4 gr3 br3 dr2 fr2 r5 l5 m4 n4 j2 hw1"), inner: bag("rð1 lv2 rg1 dl1"), vowels: bag("a9 e7 i6 o6 u6 ø3 y2 aj1 aw2 ej2"),
    codas: bag("_4 r4 l3 n3 s1"), finals: bag("_1 r4 l4 n4 m3 rn2 ld3 lf1 nd3 rð1 rd1 st2 k4 g3 rg2 rk1 v2 ð2 lm1"), syllables: [10, 3, 0], stress: ["first"],
    spelling: { ø: "ø", y: "y", j: "j", ð: "d", æ: "æ", ʤ: "dj", ʃ: "sh", x: "ch" }, endings: "ar en ing und ir ung ej ost",
  },
  { // One syllable to a word, ringing nasals
    onsets: bag("_1 l6 ʃ5 ʦ3 ʧ5 ʤ5 s4 x2 h4 t4 d3 k4 g4 p2 b3 m5 n4 j4 w4 f3 z2 lj2 ʃw1 kw1"), inner: bag("l1"), vowels: bag("a10 e6 i7 o6 u7 aj3 aw3 ej1 ja2"),
    codas: bag("_5 n4 ŋ2"), finals: bag("_8 n6 ŋ4 k1"), syllables: [10, 4, 0], stress: ["last"], spelling: { ʒ: "r" }, endings: "an o ai en u ei in ao",
  },
  { // Balanced, with s and n at the end of words
    onsets: bag("_4 p6 t5 k6 θ3 f3 s4 st2 l5 r4 m5 n4 d4 g3 kl2 kr2 pr2 tr2 pl2 b2 x1"), inner: bag("nt3 mp1 rk2 nθ1 pt1 kt1 ld1 ks1 str1"), vowels: bag("a10 e8 i7 o8 u2 ē2 ō2"),
    codas: bag("_12 n3 r3 l2 s2 m1"), finals: bag("_3 s7 n6 r3 ks1"), syllables: [1, 9, 1], stress: ["penult"],
    spelling: { ...MACRON, ē: "e", ō: "o", f: "ph", x: "ch", k: "c", "k+": "k", j: "i", w: "u", ʧ: "tch" }, endings: "os on ia eia as ene is ara",
  },
  { // Long a, v and sh, light clusters
    onsets: bag("_2 v6 r6 m6 n5 d5 t5 k5 g3 b4 p5 s5 ʃ3 ʧ2 ʤ3 h2 j2 l3 dr1 pr2 tr1 sv1"), inner: bag("ndr1 rv1 ʃt1 str1 rj1 nd2"), vowels: bag("a14 i7 u6 e4 o2 ā7 ī2 ū1"),
    codas: bag("_12 r4 n3 m1 s1 ʃ1"), finals: bag("_7 r3 n4 t2 ʃ2 m2 s1"), syllables: [2, 9, 1], stress: ["penult", "first"],
    spelling: MACRON, endings: "ara ān i pur eʃ ikā eja ant",
  },
  { // Few consonants, vowels in chains
    onsets: bag("_6 h6 k7 l6 m6 n6 p5 t6 w3 f2 ŋ1 v2 r3"), inner: bag("r1"), vowels: bag("a12 e6 i7 o7 u7 ai2 ao1 oa1 ua1 ea1"),
    codas: bag("_1"), finals: bag("_1"), syllables: [0, 9, 1], stress: ["penult"], spelling: { ŋ: "ng", ʔ: "'" }, endings: "nui ana iko loa aki ua eta oru",
  },
  { // Doubled sounds and final q
    onsets: bag("_5 k6 q3 t6 p5 s5 l4 n5 m5 v3 ŋ1 j2"), inner: bag("kk2 tt2 ll2 pp1 ss1 nn1 lv1 rn1 ŋ1 r2"), vowels: bag("a11 i9 u8 ā3 ī2 ū2"),
    codas: bag("_8 r2 l1 n2 s1"), finals: bag("_4 q4 k4 t4 n3 p1 s2"), syllables: [1, 9, 2], stress: ["first"], spelling: DOUBLE, endings: "ik aq ut miut na suk it uk",
  },
];
export const TYPE_COUNT = TYPES.length;

export interface Phonology {
  coin: (rng: Rng, brief: boolean) => Word;
  stress: Stress;
  spelling: Spelling;
  endings: Word[];
}

/** Rare choices come and go and common ones shift in weight, so two languages of one type still differ. */
const perturb = (b: Bag, rng: Rng): Bag => {
  const top = Math.max(...b.map((t) => t.weight));
  return b.filter((t) => t.weight > top / 2 || rng.chance(0.8)).map((t) => ({ ...t, weight: t.weight * Math.exp(rng.normal(0, 0.45)) }));
};

const BACKED: Record<Phone, Phone> = { e: "a", i: "u", ø: "o", y: "u" }, FRONTED: Record<Phone, Phone> = { a: "e", o: "ø", u: "y" };

function harmonise(w: Word): Word {
  const lead = w.find(isVowel);
  const map = isFront(lead) ? FRONTED : BACKED;
  return w.map((p) => map[p] ?? p);
}

export function phonology(type: number, rng: Rng): Phonology {
  const t = TYPES[type], onsets = perturb(t.onsets, rng), inner = perturb(t.inner, rng), vowels = perturb(t.vowels, rng);
  const codas = perturb(t.codas, rng), finals = perturb(t.finals, rng), draw = (b: Bag, r: Rng) => r.weighted(b, (x) => x.weight).phones;
  const coin = (r: Rng, brief: boolean): Word => {
    const [one, two, three] = t.syllables, n = r.weighted([1, 2, 3], (k) => k === 1 ? one * (brief ? 2 : 1) : k === 2 ? two : brief ? 0 : three);
    const word: Phone[] = [];
    for (let k = 0; k < n; k++) {
      const hiatus = isVowel(word.at(-1)), closed = word.length > 0 && !hiatus;
      const opening = k > 0 && !closed && r.chance(0.3) ? draw(inner, r) : draw(onsets, r);
      word.push(...(k > 0 && !opening.length && hiatus && !r.chance(0.25) ? draw(inner, r) : opening), ...draw(vowels, r), ...draw(k === n - 1 ? finals : codas, r));
    }
    return tidy(t.harmony ? harmonise(word) : word);
  };
  return { coin, stress: rng.pick(t.stress), spelling: distinctSpelling({ ...PLAIN_SPELLING, ...t.spelling }), endings: t.endings.split(" ").map((e) => [...e]) };
}
