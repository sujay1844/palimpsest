import { FIRST_YEAR, TURNS, YEARS_PER_TURN, type Settlement } from "../src/sim/people";

export function sampleTown(peak: number, id = 1): Settlement {
  const population = Uint32Array.from({ length: TURNS }, (_, t) => (t < 100 ? 0 : Math.round(200 + (peak - 200) * ((t - 100) / (TURNS - 101)) ** 1.5)));
  return {
    id, cell: 0, site: [1, 0, 0], founded: FIRST_YEAR + 100 * YEARS_PER_TURN, ended: null, names: [], cause: 0, river: 0, coastal: false, population,
    polity: new Int16Array(TURNS), people: new Int16Array(TURNS), faith: new Int16Array(TURNS), walls: [-3000, -1500, -300], burned: [-2000],
    monuments: [{ year: -1800, kind: "temple", name: "T", cause: 0 }, { year: -900, kind: "palace", name: "P", cause: 0 }],
  };
}
