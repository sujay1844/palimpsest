import { LAST_YEAR } from "../sim/people";

export type Layer = "none" | "realms" | "peoples" | "faiths";
export type Selection = { kind: "town" | "realm" | "cause" | "river"; id: number } | null;
/** `year` is negative before the present; anything earlier than the first settlers is deep time. */
export interface State { year: number; playing: boolean; layer: Layer; selected: Selection; /** Local time of day under the camera. */ hour: number; /** Share of the year since the northern spring equinox. */ season: number }

/** One source of truth for the interface; every panel redraws from it. */
export class Store {
  private listeners = new Set<(now: State, before: State) => void>();
  state: State = { year: LAST_YEAR, playing: false, layer: "realms", selected: null, hour: 10, season: 0 };

  set(change: Partial<State>): void {
    const before = this.state;
    this.state = { ...before, ...change };
    for (const listen of this.listeners) listen(this.state, before);
  }

  subscribe(listen: (now: State, before: State) => void): void {
    this.listeners.add(listen);
    listen(this.state, this.state);
  }
}
