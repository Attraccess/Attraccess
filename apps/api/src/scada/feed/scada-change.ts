import { emptyDirty, type ScadaDirty } from '../snapshot/scada-snapshot.types';

/**
 * Something the feed publishes changed. It names ids only: the publishing instance reads the new state from the
 * database. `ids` are resource ids, or Attractap reader ids for `reader`.
 */
export interface ScadaChange {
  kind: 'resource' | 'reader' | 'plugin-device' | 'all';
  ids: number[];
}

export function toDirty({ kind, ids }: ScadaChange): ScadaDirty {
  const dirty = emptyDirty();
  if (kind === 'all') dirty.all = true;
  else if (kind === 'resource') ids.forEach((id) => dirty.resourceIds.add(id));
  else if (kind === 'reader') ids.forEach((id) => dirty.readerIds.add(id));
  else dirty.pluginDevices = true;
  return dirty;
}
