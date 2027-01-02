import type { DeviceProviderRegistry } from '../provider-registry.service';

/** How long a list is taken for what a provider has now. A change it reports counts at once. */
const RECENT_MS = 10_000;

/** The list of every provider, asked for once by everybody who wants it at about the same time. */
export class RecentLists<T> {
  private readonly lists = new Map<string, { answer: Promise<T>; until: number }>();

  constructor(
    registry: Pick<DeviceProviderRegistry, 'onChange'>,
    private readonly ask: (provider: string) => Promise<T>,
  ) {
    registry.onChange(({ key }) => this.lists.delete(key));
  }

  get(provider: string): Promise<T> {
    const known = this.lists.get(provider);
    if (known && Date.now() < known.until) return known.answer;
    const entry = { answer: this.ask(provider), until: Infinity };
    this.lists.set(provider, entry);
    // Kept for a while from the answer on; a failure is not kept.
    entry.answer.then(
      () => (entry.until = Date.now() + RECENT_MS),
      () => (entry.until = 0),
    );
    return entry.answer;
  }

  forget(): void {
    this.lists.clear();
  }
}
