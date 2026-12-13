import type { DraftKeyed } from './draft';
import { keyFromName } from './keys';

/** The item under a new name. Its key follows until flows may use it or somebody chose one. */
export function renamed<Item extends DraftKeyed>(
  item: Item,
  name: string,
  siblings: readonly DraftKeyed[],
  fallback: string,
): Item {
  if (item.isSaved || item.hasOwnKey) return { ...item, name };
  const taken = siblings.filter(({ uid }) => uid !== item.uid).map(({ key }) => key);
  return { ...item, name, key: keyFromName(name, taken, fallback) };
}
