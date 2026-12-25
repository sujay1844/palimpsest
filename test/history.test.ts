import { expect, test } from "bun:test";
import { peopleIn, TURNS, turnOf, YEARS_PER_TURN } from "../src/sim/people";
import { run } from "./sample-world";

const { planet, h } = run();

test("civilisation happens", () => {
  expect(h.settlements.length).toBeGreaterThan(50);
  expect(h.polities.length).toBeGreaterThan(5);
  expect(h.routes.length).toBeGreaterThan(20);
});

test("towns stand on dry land, alone in their cell, and only have people while they exist", () => {
  for (const s of h.settlements) {
    expect(planet.terrain.elevation[s.cell]!).toBeGreaterThan(0);
    for (let t = 0; t < TURNS; t++) {
      if (t < turnOf(s.founded) || (s.ended !== null && t >= turnOf(s.ended))) expect(s.population[t]).toBe(0);
    }
  }
  const now = h.settlements.filter((s) => s.ended === null).map((s) => s.cell);
  expect(new Set(now).size).toBe(now.length);
});

test("a town is only ever ruled by a realm that exists at the time", () => {
  for (const s of h.settlements) s.polity.forEach((p, t) => {
    if (p < 0) return;
    const realm = h.polities[p]!;
    expect(t).toBeGreaterThanOrEqual(turnOf(realm.founded));
    if (realm.ended !== null) expect(t).toBeLessThanOrEqual(turnOf(realm.ended));
  });
});

test("everything that ever happened traces back to the origin", () => {
  for (const c of planet.chronicle.all) expect(planet.chronicle.why(c.id).at(-1)!.kind).toBe("origin");
});

test("routes connect the towns they claim to, step by adjacent step", () => {
  for (const r of h.routes) {
    expect([r.cells[0], r.cells.at(-1)].sort()).toEqual([h.settlements[r.a]!.cell, h.settlements[r.b]!.cell].sort());
    for (let i = 1; i < r.cells.length; i++) expect(planet.grid.nbr.subarray(r.cells[i]! * 6, r.cells[i]! * 6 + 6).includes(r.cells[i - 1]!)).toBe(true);
  }
});

test("colonies are strong enough to outlive their founders' first winter", () => {
  const brief = h.settlements.filter((s) => s.ended !== null && s.ended - s.founded <= YEARS_PER_TURN);
  expect(brief.length).toBeLessThan(h.settlements.length * 0.02);
});

test("nobody lives in deep time", () => {
  for (const s of h.settlements) expect(peopleIn(s, -1e8)).toBe(0);
});
