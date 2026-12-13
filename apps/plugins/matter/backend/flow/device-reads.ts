// Reads of single attributes for flows. Each part of a device is read by one read at a time, and few parts at once; what
// is asked for a part meanwhile goes out together in its next read. So any number of flows can read a device at once,
// each gets a value read after it asked, and a part that does not answer holds up no other.
import { MAX_READ_ATTRIBUTES, type AttributeReadResult } from '@attraccess/matter-contract';

export type AttributeAddress = { clusterId: number; attributeId: number };
export type DeviceReader = (
  target: { nodeId: string; endpointId: number; attributes: AttributeAddress[] },
  deadlineMs: number,
) => Promise<AttributeReadResult>;

type Batch = {
  endpointId: number;
  attributes: Map<string, AttributeAddress>;
  deadline: number;
  result: Promise<AttributeReadResult>;
  settle: { resolve: (result: AttributeReadResult) => void; reject: (error: unknown) => void };
};
type Device = { waiting: Batch[]; reading: Set<number> };

const keyOf = ({ clusterId, attributeId }: AttributeAddress) => `${clusterId}.${attributeId}`;

/** A device gets at least this long; whoever asked gives up on time anyway. */
const MIN_DEADLINE_MS = 1_000;
/** Parts of one device read at the same time: more would only queue up in the device. */
export const PARTS_AT_ONCE = 4;

export class ReadTimeoutError extends Error {}

export class DeviceReads {
  private readonly devices = new Map<string, Device>();

  constructor(private readonly reader: DeviceReader) {}

  /** The attribute as the device answers now; rejects with `ReadTimeoutError` when that takes longer than `limitMs`. */
  async read(
    nodeId: string,
    endpointId: number,
    attribute: AttributeAddress,
    limitMs: number,
  ): Promise<AttributeReadResult> {
    const { result } = this.join(nodeId, endpointId, attribute, Date.now() + limitMs);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ReadTimeoutError('The device did not answer in time.')), limitMs);
    });
    try {
      return await Promise.race([result, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The read that will ask for the attribute: one that did not start yet, or a new one. */
  private join(nodeId: string, endpointId: number, attribute: AttributeAddress, deadline: number): Batch {
    const device = this.devices.get(nodeId) ?? { waiting: [], reading: new Set<number>() };
    this.devices.set(nodeId, device);
    let batch = device.waiting.find(
      (candidate) => candidate.endpointId === endpointId && candidate.attributes.size < MAX_READ_ATTRIBUTES,
    );
    if (!batch) {
      batch = newBatch(endpointId);
      device.waiting.push(batch);
    }
    batch.attributes.set(keyOf(attribute), attribute);
    batch.deadline = Math.max(batch.deadline, deadline);
    // In the next turn, so what is asked for at the same moment goes out together.
    queueMicrotask(() => this.startNext(nodeId, device));
    return batch;
  }

  private startNext(nodeId: string, device: Device): void {
    while (device.reading.size < PARTS_AT_ONCE) {
      const index = device.waiting.findIndex((batch) => !device.reading.has(batch.endpointId));
      if (index === -1) break;
      const [batch] = device.waiting.splice(index, 1);
      device.reading.add(batch.endpointId);
      void this.run(nodeId, batch).finally(() => {
        device.reading.delete(batch.endpointId);
        this.startNext(nodeId, device);
      });
    }
    if (device.reading.size === 0 && device.waiting.length === 0) this.devices.delete(nodeId);
  }

  /** Never rejects: whoever asked hears of it through the batch. */
  private async run(nodeId: string, batch: Batch): Promise<void> {
    try {
      const remaining = batch.deadline - Date.now();
      // Everyone who asked gave up already.
      if (remaining <= 0) throw new ReadTimeoutError('The device did not answer in time.');
      batch.settle.resolve(
        await this.reader(
          { nodeId, endpointId: batch.endpointId, attributes: [...batch.attributes.values()] },
          Math.max(MIN_DEADLINE_MS, Math.ceil(remaining)),
        ),
      );
    } catch (error) {
      batch.settle.reject(error);
    }
  }
}

function newBatch(endpointId: number): Batch {
  let settle = {} as Batch['settle'];
  const result = new Promise<AttributeReadResult>((resolve, reject) => (settle = { resolve, reject }));
  // Whoever waits sees the failure; nobody waiting any more is no unhandled one.
  result.catch(() => undefined);
  return { endpointId, attributes: new Map(), deadline: 0, result, settle };
}
