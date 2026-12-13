/** What a reader picture weighs in the cache. */
export interface CachedPicture {
  jpeg: Buffer;
}

export interface ReaderImageCacheLimits {
  /** Pictures past this, least recently used first, are dropped. */
  maxBytes: number;
  /** A picture is made again after this; Infinity: never. */
  ttlMs: number;
  /** A picture that failed (null) is tried again after this. */
  failureTtlMs: number;
}

/** Handed to whoever makes a picture: a picture made the second best way asks to be made again sooner. */
export interface CacheEntryControl {
  expireIn(ms: number): void;
}

interface Entry<T> {
  image: Promise<T | null>;
  /** Set once made: the picture, or null when it failed. */
  settled?: T | null;
  bytes: number;
  expiresAt: number;
}

/**
 * Reader pictures in memory, by key: each made once, shared by everyone asking while it is made, kept until it expires
 * or the cache is past its size (least recently used first). A picture still being made is never dropped.
 */
export class ReaderImageCache<T extends CachedPicture> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(private readonly limits: ReaderImageCacheLimits) {}

  load(key: string, make: (entry: CacheEntryControl) => Promise<T | null>): Promise<T | null> {
    const now = Date.now();
    const known = this.entries.get(key);
    if (known && known.expiresAt > now) {
      // Most recently used last.
      this.entries.delete(key);
      this.entries.set(key, known);
      return known.image;
    }
    let ttlMs: number | undefined;
    const entry = { bytes: 0, expiresAt: now + this.limits.ttlMs } as Entry<T>;
    entry.image = make({ expireIn: (ms) => (ttlMs = ms) });
    this.entries.delete(key);
    this.entries.set(key, entry);
    const settle = (image: T | null) => {
      entry.settled = image;
      entry.bytes = image?.jpeg.length ?? 0;
      const lifetime = image ? ttlMs : this.limits.failureTtlMs;
      if (lifetime !== undefined) entry.expiresAt = Math.min(entry.expiresAt, Date.now() + lifetime);
      this.evict();
    };
    void entry.image.then(settle, () => settle(null));
    return entry.image;
  }

  /** A picture already made; null when it failed; undefined when unknown or still being made. */
  peek(key: string): T | null | undefined {
    const known = this.entries.get(key);
    return known && known.expiresAt > Date.now() ? known.settled : undefined;
  }

  private evict(): void {
    const now = Date.now();
    let total = 0;
    for (const [key, entry] of [...this.entries].reverse()) {
      total += entry.bytes;
      if (entry.settled !== undefined && (total > this.limits.maxBytes || entry.expiresAt <= now)) {
        this.entries.delete(key);
      }
    }
  }
}
