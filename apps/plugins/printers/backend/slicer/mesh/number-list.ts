// Growing lists of numbers for models and toolpaths of millions of lines, without an object or 8 bytes per number.
type NumberArray = Float32Array | Uint8Array;

class NumberList<T extends NumberArray> {
  length = 0;

  constructor(
    private readonly create: (length: number) => T,
    private items: T,
  ) {}

  push(value: number): void {
    if (this.length === this.items.length) {
      const larger = this.create(this.items.length * 2);
      larger.set(this.items);
      this.items = larger;
    }
    this.items[this.length++] = value;
  }

  at(index: number): number {
    return this.items[index];
  }

  /** The bytes of the list. Not a copy: nothing may be added afterwards. */
  bytes(): Buffer {
    return Buffer.from(this.items.buffer, 0, this.length * this.items.BYTES_PER_ELEMENT);
  }
}

export type { NumberList };
export const floatList = () => new NumberList((length) => new Float32Array(length), new Float32Array(1024));
export const byteList = () => new NumberList((length) => new Uint8Array(length), new Uint8Array(1024));
