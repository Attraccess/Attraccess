// Reads of single attributes for flows. One read per device runs at a time; what is asked for meanwhile goes out
// together in the next one, so any number of flows can read a device at once and each gets a value read after it asked.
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
};

const keyOf = ({ clusterId, attributeId }: AttributeAddress) => `${clusterId}.${attributeId}`;

/** A device gets at least this long; whoever asked gives up on time anyway. */
const MIN_DEADLINE_MS = 1_000;

export class ReadTimeoutError extends Error {}

export class DeviceReads {
  /** The last read of each device, running or waiting. */
  private readonly tails = new Map<string, Promise<unknown>>();
  /** Reads that did not start yet and still take more attributes. */
  private readonly waiting = new Map<string, Batch[]>();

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

  private join(nodeId: string, endpointId: number, attribute: AttributeAddress, deadline: number): Batch {
    const waiting = this.waiting.get(nodeId) ?? [];
    const open = waiting.find(
      (batch) => batch.endpointId === endpointId && batch.attributes.size < MAX_READ_ATTRIBUTES,
    );
    if (open) {
      open.attributes.set(keyOf(attribute), attribute);
      open.deadline = Math.max(open.deadline, deadline);
      return open;
    }
    const batch = { endpointId, attributes: new Map([[keyOf(attribute), attribute]]), deadline } as Batch;
    this.waiting.set(nodeId, [...waiting, batch]);
    const run = (this.tails.get(nodeId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        const left = (this.waiting.get(nodeId) ?? []).filter((candidate) => candidate !== batch);
        if (left.length > 0) this.waiting.set(nodeId, left);
        else this.waiting.delete(nodeId);
        const remaining = batch.deadline - Date.now();
        // Everyone who asked gave up already.
        if (remaining <= 0) throw new ReadTimeoutError('The device did not answer in time.');
        return this.reader(
          { nodeId, endpointId, attributes: [...batch.attributes.values()] },
          Math.max(MIN_DEADLINE_MS, Math.ceil(remaining)),
        );
      });
    batch.result = run;
    // Whoever waits sees the failure; nobody waiting any more is no unhandled one.
    run.catch(() => undefined);
    this.tails.set(nodeId, run);
    void run
      .finally(() => {
        if (this.tails.get(nodeId) === run) this.tails.delete(nodeId);
      })
      .catch(() => undefined);
    return batch;
  }
}
