// The last known inventory of each connection, so that its devices are described while it cannot be heard. It holds no
// values of devices, and losing it costs nothing but that: what cannot be read is treated as not known.
import type { PluginContext, PluginStorageTablesApi } from '@attraccess/plugins-backend-sdk';
import type { zigbeeStorage } from '../storage';
import { record } from '../z2m/json';
import type { BridgeConfig, Inventory } from './model';

/** Goes up with every change of `Inventory` that an older or newer plugin could not read. */
const INVENTORY_VERSION = 1;
const SAVE_AFTER_MS = 200;

type Place = Pick<BridgeConfig, 'id' | 'mqttServerId' | 'baseTopic'>;

const placeOf = ({ mqttServerId, baseTopic }: Place): string => `${mqttServerId} ${baseTopic}`;

function isInventory(value: unknown): value is Inventory {
  const inventory = record(value);
  if (!inventory || !Array.isArray(inventory['devices']) || !Array.isArray(inventory['groups'])) return false;
  if (inventory['info'] !== null && !record(inventory['info'])) return false;
  const named = (entry: unknown) => typeof record(entry)?.['name'] === 'string';
  return (
    inventory['devices'].every(
      (entry) =>
        named(entry) &&
        typeof entry.ieee === 'string' &&
        (entry.definition === null || Array.isArray(record(entry.definition)?.['exposes'])),
    ) && inventory['groups'].every((entry) => named(entry) && Array.isArray(entry.members))
  );
}

export class InventoryStore {
  private readonly waiting = new Map<number, { place: Place; inventory: Inventory; timer: NodeJS.Timeout }>();
  private readonly writing = new Map<number, Promise<void>>();

  constructor(
    private readonly tables: PluginStorageTablesApi<typeof zigbeeStorage.tables>,
    private readonly logger: PluginContext['logger'],
  ) {}

  /** Null when there is none of this place, or one that this version of the plugin cannot read. */
  async load(place: Place): Promise<Inventory | null> {
    const row = await this.tables.inventories.get({ bridgeId: place.id });
    if (row?.version !== INVENTORY_VERSION || row.place !== placeOf(place)) return null;
    const inventory: unknown = row.inventory;
    return isInventory(inventory) ? inventory : null;
  }

  /** Written shortly after, so that a burst of messages is one write. */
  save(place: Place, inventory: Inventory): void {
    const timer = this.waiting.get(place.id)?.timer ?? setTimeout(() => void this.flush(place.id), SAVE_AFTER_MS);
    this.waiting.set(place.id, { place, inventory, timer });
  }

  private flush(id: number): Promise<void> {
    const waiting = this.waiting.get(id);
    if (!waiting) return this.writing.get(id) ?? Promise.resolve();
    clearTimeout(waiting.timer);
    this.waiting.delete(id);
    const { place, inventory } = waiting;
    const row = { bridgeId: id, version: INVENTORY_VERSION, place: placeOf(place), inventory };
    // One after the other: an older list must not land last.
    const written = (this.writing.get(id) ?? Promise.resolve())
      .then(async () => void (await this.tables.inventories.upsert(row, { conflictOn: ['bridgeId'] })))
      .catch((error) => this.logger.warn?.(`Zigbee2MQTT: the device list could not be saved: ${String(error)}`))
      .finally(() => {
        if (this.writing.get(id) === written) this.writing.delete(id);
      });
    this.writing.set(id, written);
    return written;
  }

  /**
   * Forgets the inventory of a connection that was deleted or moved; its connection is stopped by then. Only the one of
   * that place: another instance may have written the one of the new place already.
   */
  async drop(place: Place): Promise<void> {
    const waiting = this.waiting.get(place.id);
    if (waiting) clearTimeout(waiting.timer);
    this.waiting.delete(place.id);
    await this.writing.get(place.id);
    await this.tables.inventories.delete({ bridgeId: place.id, place: placeOf(place) });
  }

  async flushAll(): Promise<void> {
    await Promise.all([...new Set([...this.waiting.keys(), ...this.writing.keys()])].map((id) => this.flush(id)));
  }
}
