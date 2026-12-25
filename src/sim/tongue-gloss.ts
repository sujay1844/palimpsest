import type { Concept } from "./people";

const QUALITIES: Partial<Record<Concept, string>> = {
  new: "new", old: "old", great: "great", small: "small", high: "high", low: "low", north: "northern", south: "southern", east: "eastern",
  west: "western", red: "red", white: "white", black: "black", green: "green", holy: "holy", lost: "lost",
};
const UNCOUNTED = new Set<Concept>(["stone", "salt", "gold", "copper", "iron", "grain", "winter", "fire", "victory", "peace"]);

export const isQuality = (c: Concept) => c in QUALITIES;
const phrase = (c: Concept, thing: string) => QUALITIES[c] ? `the ${QUALITIES[c]} ${thing}` : UNCOUNTED.has(c) ? c : `the ${c}`;

const PLACES = new Set<Concept>([
  "river", "ford", "mouth", "lake", "sea", "bay", "island", "hill", "mountain", "pass", "valley", "plain", "forest", "marsh", "desert", "spring",
  "field", "bridge", "harbour", "market", "wall", "fort", "town", "house", "temple", "tomb", "road",
]);

/** Puts the thing named first and what qualifies it after, whichever way round they arrive: a place, then other nouns, then qualities. */
export function headFirst(concepts: readonly Concept[]): Concept[] {
  const nouns = concepts.filter((c) => !isQuality(c)), head = nouns.find((c) => PLACES.has(c)) ?? nouns[0];
  return [...nouns.filter((c) => c === head), ...nouns.filter((c) => c !== head), ...concepts.filter(isQuality)];
}

/** Plain English for a compound; `thing` stands in when no element says what is being named. */
export function describe(concepts: readonly Concept[], thing = "place"): string {
  const ordered = headFirst(concepts), [head, ...rest] = ordered;
  if (isQuality(head)) return `the ${ordered.map((c) => QUALITIES[c]).join(" ")} ${thing}`;
  if (!rest.length) return `${thing} of ${phrase(head, thing)}`;
  const qualities = rest.filter(isQuality).map((c) => QUALITIES[c]!), owners = rest.filter((c) => !isQuality(c)).map((c) => phrase(c, thing));
  return [[...qualities, head].join(" "), ...owners].join(" of ");
}

/** Everyday compounds that replace an old word: "harbour" becomes "sea-house". */
export const PARAPHRASES: Partial<Record<Concept, readonly [Concept, Concept]>> = {
  sea: ["lake", "great"], lake: ["sea", "small"], bay: ["mouth", "sea"], island: ["stone", "sea"], mountain: ["hill", "great"], hill: ["mountain", "small"],
  pass: ["road", "high"], valley: ["plain", "low"], marsh: ["lake", "grain"], desert: ["plain", "salt"], spring: ["river", "small"], ford: ["road", "river"],
  harbour: ["house", "sea"], market: ["field", "gold"], fort: ["house", "stone"], town: ["house", "great"], temple: ["house", "god"], tomb: ["house", "old"],
  bridge: ["road", "tree"], king: ["people", "great"], winter: ["storm", "white"], storm: ["fire", "sea"], star: ["sun", "small"], moon: ["sun", "white"],
  eagle: ["king", "storm"], serpent: ["fish", "field"], forest: ["tree", "great"], wall: ["stone", "high"], copper: ["gold", "red"], iron: ["stone", "black"],
};

export const EPITHETS = [
  "the Great", "the Old", "the Younger", "the Red", "the Black", "the Pale", "the Tall", "the Lame", "the Silent", "the Bold", "the Unready", "the Just",
  "the Cruel", "the Kind", "the Builder", "the Lawgiver", "the Navigator", "the Wolf", "the Bull", "the Eagle", "the Serpent", "the Exile", "the Returned",
  "the Unburied", "the Twice-Crowned", "the Boy King", "the Horse-Breaker", "the Wall-Raiser", "the Salt-Giver", "the Star-Reader", "the Bridge-Maker",
  "the Lion-Hearted", "the Sleepless", "the Generous", "the Stern", "the Fair", "the Peacemaker", "the Ironhanded", "the Weaver", "the Drowned",
] as const;

/** Fragments refused anywhere in a name, and whole names refused because they are English words or real places. */
const FRAGMENTS = /fuck|shit|cunt|kunt|cock|kock|dick|piss|twat|wank|slut|whore|hore$|bitch|bich|fag|nig[aeg]|nigg|kike|spic|chink|gook|coon|paki|anus|anal|penis|vagin|vulva|rape|nazi|hitler|porn|semen|poop|fart|turd|arse|dyke|tranny|retard|jizz|boob|kaf+ir|dildo|pube|puss|crap|negr|tits|tities|titty|cum$|^cum|fuk|phuk|puta|merd|scrot|testic|bastard|butt|orgas|incest/;
const WHOLE = new Set((
  "king dung dong ass tit jew dik sex poo pee bum wop jap hoe hell damn satan jesus allah buddha mama papa dada lol yes no die kill dead gay homo lesb moron idiot toilet banana pepsi google " +
  "nike lego sony tesla honda toyota china iran iraq india japan korea cuba kenya nepal ghana mali chad peru chile turkey paris london rome berlin moscow cairo tokyo " +
  "delhi oslo milan lima troy athens sparta russia poland spain france italy egypt sudan syria israel canada america mexico brazil kabul seoul hanoi manila havana " +
  "murder human mother father baby devil demon butter pasta pizza taco sushi soda coffee lemon salad potato tomato panda koala tiger lion shark table paper water").split(" "));

export const bare = (text: string) => text.normalize("NFD").replace(/ø/g, "o").replace(/[^\p{L}]/gu, "").toLowerCase();

export const isUnfit = (text: string): boolean => { const t = bare(text); return FRAGMENTS.test(t) || WHOLE.has(t); };
