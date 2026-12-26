# How the world works

One word goes in. A program with no maps, name lists or saved history turns it into a planet, 252 million years of moving continents and 6,000 years of people. This page explains the rules it follows, in the order it follows them.

The examples come from the world you get by typing `palimpsest`. Type the same word and you will find the same towns.

- [The one rule](#the-one-rule)
- [The planet](#the-planet)
- [People and towns](#people-and-towns)
- [Realms and war](#realms-and-war)
- [Things nobody chose](#things-nobody-chose)
- [Languages and names](#languages-and-names)
- [What you see on the ground](#what-you-see-on-the-ground)
- [What it leaves out](#what-it-leaves-out)

## The one rule

**Nothing may happen without a reason.** Every event goes into one long list, the chronicle, and has to point at earlier events that caused it. The code refuses an entry with no cause, or one that blames something later than itself. Only the first entry, the birth of the planet, is excused.

That is why "Why?" always has an answer and always ends. Here is the chain under Kechrau, the city in the demo film:

| When | What | Why it matters |
|---|---|---|
| 3,200 years ago | Bienwen is founded | Settlers stopped where a great river meets the sea |
| 11,000 years ago | A river to the sea | Rain gathered 1,465 m up and ran downhill |
| 168 million years ago | A mountain range | Something had to lift the ground that high |
| 168 million years ago | Two continents colliding | Neither would sink, so the crust crumpled |
| 174 million years ago | A continent torn apart | The split set one of them moving |
| 252 million years ago | Plate F | The crust cracked into plates |
| 4.5 billion years ago | The planet forms | The end of every chain |

An event can have several causes. The panel follows the main one and lists the rest as "also because", and you can click those to follow them instead.

The word you type seeds the random numbers. Each part of the simulation has its own stream of them, so changing how one part works does not reshuffle the others.

## The planet

The planet is small, 1,000 km in radius against Earth's 6,371. It is divided into 163,842 cells about 9 km apart. The plates move on a coarser grid of 40,962.

### Plates

The crust starts as 9 to 12 plates carrying one rough supercontinent. It then runs for 84 steps of 3 million years.

- **Ocean meets continent.** The ocean floor sinks, and mountains rise behind the coast.
- **Ocean meets ocean.** The older, colder side sinks, and volcanoes rise beside the trench.
- **Continent meets continent.** Neither sinks. The crust thickens into a range, and the two plates drag on each other until they move together.
- **Plates part.** New ocean floor fills the gap. It sits high while young and sinks as it ages.
- **Three times**, the plate carrying the most land is torn in two.
- **Six plumes** of hot rock stay put while plates slide over them, leaving trails of volcanoes. History uses these again later.

Mountains wear down all the while, so old ranges are low and young ones are high.

### Rivers and valleys

Sea level is set so that 34% of the surface is land. Then come 34 rounds of erosion. In each round, water finds its way downhill from every cell, and the more water passes through a place, the faster it cuts. Hollows fill up and become lakes. Young ranges keep rising while this goes on.

### Climate

Winds blow in belts, as on Earth: easterlies in the tropics, westerlies in the middle latitudes, easterlies again near the poles. Air picks up water over warm sea and drops it when it is forced up a slope, so the far side of a range is dry. The program works out two half-years, with the belts shifted north and then south, which gives some places wet summers and others wet winters.

It gets 6 °C colder for each kilometre you climb. Temperature, rainfall and the season of the rain decide which of 14 biomes a cell belongs to, counting ocean and ice.

Rain that does not evaporate runs into the rivers. Anything carrying at least 14 m³ a second counts as a river, and this world has 1,211 of them.

## People and towns

History moves in turns of ten years, 601 of them. Each turn runs in this order: disasters and beliefs, growth, roads and inventions, then realms and wars.

### Where people start

Farming begins by itself in up to seven rich places, at least 550 km apart. The first starts 6,000 years ago and the others follow within 1,300 years. Each has its own people and its own language. Everyone later descends from these.

### Why a town is where it is

A town needs a reason. The program looks for river mouths, places where rivers join, fords, sheltered bays, lakeshores, mountain passes, desert springs, deposits of salt, copper, iron or gold, and deep soil. Each has a worth. A big river mouth or a gold find beats a patch of good soil.

### How a town grows

A town grows toward the number of people it can feed, quickly when there is room and slowly near the limit. If the limit drops below its population, it shrinks. That limit comes from:

- the harvest from its fields, which reach two cells out at most, and depend on soil, rivers and this decade's weather
- the inventions it knows
- trade with every town it has an open route to, worth half as much again by sea
- the taxes of a whole realm, if it is the capital

Trade is why cities cluster. A good site next to large towns becomes a large town.

A town of 500 or more that is at least 72% full may send settlers to the best free site they can reach. Without sails they can cross 3 cells of water. With sails it is 24, and a compass allows some voyages of 70. A town that falls below 45 people is abandoned.

### Roads and sea lanes

A new town looks for the easiest paths to its three nearest neighbours, avoiding steep and frozen ground and following rivers. A path becomes a road once both ends have 400 people. A sea lane also needs sailing.

### Inventions

An invention has an earliest date, a town size, and usually something the place must have.

| Invention | From (years ago) | Town size | Needs | Effect |
|---|---|---|---|---|
| Irrigation | 5,400 | 500 | A river | 45% more food |
| Sailing | 4,600 | 500 | A coast | Sea lanes, colonies overseas |
| Bronze | 3,600 | 900 | Copper nearby | 10% more food, stronger armies |
| Writing | 3,400 | 3,000 | | Coins and printing later, academies |
| Riding | 3,000 | 700 | Steppe or savanna | Stronger armies |
| Iron | 1,500 | 1,200 | Bronze, iron ore nearby | 30% more food, much stronger armies |
| Coins | 1,100 | 5,000 | Writing | 10% more food, more trade |
| Heavy plough | 700 | 2,500 | Iron | 50% more food |
| Compass | 650 | 8,000 | Sailing, a coast | Long voyages |
| Printing | 420 | 15,000 | Writing | 15% more food |

Inventing something is rare. Learning it is easier: each turn, a town has a 14% chance of picking up any invention known by a neighbour on an open route. So ideas travel along roads and ships, and remote places get them late or never.

## Realms and war

An independent town of 1,500 or more may crown a king. From then on:

- **Strength** depends on how many people the realm has, whether its capital has bronze, iron and riders, and how able the ruler is. Rulers are drawn at random and most are ordinary.
- **Growth.** A realm takes neighbouring towns that belong to nobody if it is strong enough. It prefers rich towns that it already surrounds and that lie near its capital.
- **War.** To attack another realm it must be at least 10% stronger. The reason recorded is the first that applies: hunger at home, ore in the target town, a different faith, or an old claim.
- **Battle.** The stronger side usually wins, not always. Recent walls turn an attack away 40% of the time. When they fail, the town is more likely to be burned.
- **Peace.** A war is meant to last 10 to 50 years, followed by a truce of 30 to 80.
- **Revolt.** Large realms, realms in trouble and realms with poor rulers break up. The part that leaves is far from the capital, and more likely to speak another language. In a big empire one revolt can set off more.

A capital of 7,000 or more sometimes builds a temple, palace, tomb, lighthouse or academy.

The `palimpsest` world had 305 realms. 55 are left.

## Things nobody chose

These strike at random, but what they do depends on what is there. While 40 towns or fewer are alive, no disaster can wipe one out in a stroke, or some worlds would end before they began.

- **Drought** covers an area 120 to 380 km in radius for 20 to 50 years and cuts harvests by 30% to 65%. A dry-country town can lose its last well and empty at once.
- **Eruptions** happen at the plumes that have been there since deep time. One dims the sun for 1,200 km around, cuts harvests by 40% for 20 years, and buries towns within 70 km.
- **Plague** starts in a city of more than 4,000 with at least two open routes. It travels along those routes, town by town, and kills between 7% and 50% of each. The roads that made a city rich also bring the plague to it.
- **Faiths** begin with a prophet in a town that has recently suffered. They spread through neighbours and through rulers. A realm of one faith is quicker to attack a realm of another.

Trouble is remembered for decades. If settlers leave a town in a drought, their new town lists that drought among its causes. So does a war started by a hungry king.

## Languages and names

Every founding people gets a language made from scratch: a set of sounds, rules for building syllables, a way of spelling, and words for 67 ideas such as river, king, wolf and old. The languages come in 13 broad types, so the ones in a world do not all sound alike.

Place names are built from those words. Bienwen is *bien*, river, with *-wen*, place of. Reading a name tells you what the founders saw.

### How languages split

After 900 years, a people with 16 or more towns may drift apart into two. Each half gets its own daughter language, made by applying a few sound changes to every word. There are 82 of these changes, most of them modelled on ones known from real languages, such as p becoming f at the start of words. A change applies everywhere it can, with no exceptions, so related languages differ in regular ways. They also lose words, coin new ones and borrow from neighbours.

`palimpsest` started with 7 languages and has made 93.

### How names change

A town's name can change in three ways. Its own language can drift. New rulers can hold it for over a century until people speak their language, and bend the name to fit. Or the rulers can replace it. Kechrau has been through all three:

| Years ago | Name | What happened |
|---|---|---|
| 3,200 | Bienwen | Founded, "place of the river" |
| 2,230 | Pienfen | b hardened to p at the start of words, then w became v, spelled f |
| 1,510 | Peienfen | Speakers of another language reshaped its syllables |
| 1,070 | Ffeiinfin | e rose to i before n, and p became f |
| 890 | Kechrau | Rulers struck out the old name and wrote "town of the king" |

## What you see on the ground

History only stores a town's population, walls, fires and monuments. The streets and houses are worked out from that when you fly close.

- **Streets** start from the real roads leading into town and branch from there. They bridge rivers up to 190 m wide.
- **Houses** fill in from the middle, each with the year it was built. Scrub back through time and they disappear in the right order. Burned houses are rebuilt. The oldest are huts, and from about 3,800 years ago houses replace them.
- **Walls** ring the town as big as it was when they went up, so a city that outgrew its wall has streets on both sides of it.
- **Ruins.** When a town dies, its buildings decay and plants take the ground back.
- **People** walk the streets, one drawn for every 14 who live there, up to 5,000. Merchant ships sail the sea lanes that were open that year.

The hour and season dials change light, lamps, snow and fields. They change nothing in the history.

## What it leaves out

- **There are no individual people.** Towns are the smallest thing with a life of its own. Rulers are a name, a level of skill and a length of reign.
- **The ice age is only a story.** The chronicle says rivers and coasts took their present shape as the ice melted, but the program does not simulate ice sheets or a changing climate.
- **The sentences are written in advance.** The program picks the event, the place, the names and the causes. The wording comes from templates.
- **The numbers were tuned by eye**, to give worlds that are varied and believable. They are not fitted to real history.

## Three worlds compared

The rules are the same each time. Only the word changes.

| | `palimpsest` | `midwinter` | `tennica` |
|---|---|---|---|
| People today | 21.8 million | 18.7 million | 15.6 million |
| Towns today | 2,649 | 2,290 | 2,028 |
| Towns ever founded | 2,842 | 2,437 | 2,185 |
| Realms ever, and today | 305, 55 | 224, 70 | 237, 70 |
| Languages | 93 | 67 | 69 |
| Faiths | 2 | 7 | 5 |
| Rivers | 1,211 | 1,341 | 1,471 |
| Events in the chronicle | 31,728 | 23,168 | 22,988 |

## Where to find it in the code

| Topic | File |
|---|---|
| The chronicle | [`src/core/causes.ts`](../src/core/causes.ts) |
| Plates | [`src/sim/tectonics.ts`](../src/sim/tectonics.ts) |
| Erosion and lakes | [`src/sim/terrain.ts`](../src/sim/terrain.ts) |
| Climate | [`src/sim/climate.ts`](../src/sim/climate.ts) |
| Rivers | [`src/sim/rivers.ts`](../src/sim/rivers.ts) |
| Town sites | [`src/sim/history/sites.ts`](../src/sim/history/sites.ts) |
| Growth, roads, inventions | [`src/sim/history/towns.ts`](../src/sim/history/towns.ts) |
| Realms and war | [`src/sim/history/realms.ts`](../src/sim/history/realms.ts) |
| Disasters, faiths, peoples | [`src/sim/history/fate.ts`](../src/sim/history/fate.ts) |
| Languages and names | [`src/sim/tongues.ts`](../src/sim/tongues.ts), [`src/sim/tongue-rules.ts`](../src/sim/tongue-rules.ts) |
| Town layout | [`src/city/plan.ts`](../src/city/plan.ts) |
