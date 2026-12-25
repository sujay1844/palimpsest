type Child = Node | string | null | false | undefined;

/** Creates an element: `h("button.play", { onclick }, "Play")`. */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, props: Partial<HTMLElementTagNameMap[K]> & { title?: string } = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split("."), el = document.createElement(tag as K);
  el.className = classes.join(" ");
  Object.assign(el, props);
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false && c !== undefined));
  return el;
}

const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
export const count = (n: number) => whole.format(n);

/** Years are counted back from the present day of the simulation. */
export function ago(year: number): string {
  const y = -year;
  if (y >= 1e9) return `${(y / 1e9).toFixed(1)} billion years ago`;
  if (y >= 1e6) return `${Math.round(y / 1e6)} million years ago`;
  return y <= 0 ? "today" : `${count(y)} years ago`;
}
