/** Binary min-heap of integer items keyed by float priority; ties break on item id so results are deterministic. */
export class MinHeap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number { return this.items.length; }

  push(item: number, key: number): void {
    const { items, keys } = this;
    let i = items.length;
    items.push(item); keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(key, item, keys[p]!, items[p]!)) break;
      items[i] = items[p]!; keys[i] = keys[p]!;
      i = p;
    }
    items[i] = item; keys[i] = key;
  }

  pop(): number {
    const { items, keys } = this, top = items[0]!, item = items.pop()!, key = keys.pop()!, n = items.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && before(keys[c + 1]!, items[c + 1]!, keys[c]!, items[c]!)) c++;
      if (!before(keys[c]!, items[c]!, key, item)) break;
      items[i] = items[c]!; keys[i] = keys[c]!;
      i = c;
    }
    items[i] = item; keys[i] = key;
    return top;
  }
}

const before = (ka: number, a: number, kb: number, b: number) => ka < kb || (ka === kb && a < b);
