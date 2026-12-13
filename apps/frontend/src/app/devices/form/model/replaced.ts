/** The list with the item of the same `uid` replaced. */
export const replaced = <Item extends { uid: string }>(items: readonly Item[], next: Item): Item[] =>
  items.map((item) => (item.uid === next.uid ? next : item));

export const without = <Item extends { uid: string }>(items: readonly Item[], uid: string): Item[] =>
  items.filter((item) => item.uid !== uid);
