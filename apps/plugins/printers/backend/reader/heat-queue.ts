// Temperatures asked for at a reader. People tap faster than a printer answers, and what they tapped last has to hold:
// above all, nothing heats any more after "Off".
import type { Operation } from '../control/operations';

type Heat = Extract<Operation, { type: 'temperature' }>;

interface Waiting {
  /** Per heater the last one asked for, until it is sent. */
  wanted: Map<Heat['heater'], Heat>;
  /** Ends with the last tap so far. */
  tail: Promise<unknown>;
}

const isHeat = (operations: readonly Operation[]): operations is Heat[] =>
  operations.length > 0 && operations.every(({ type }) => type === 'temperature');

export class HeatQueue {
  private readonly printers = new Map<number, Waiting>();

  /** What a tap asks for: temperatures in their turn, everything else one after the other. */
  async send(
    printerId: number,
    operations: readonly Operation[],
    send: (operation: Operation) => Promise<unknown>,
  ): Promise<void> {
    if (isHeat(operations)) return this.heat(printerId, operations, send);
    for (const operation of operations) await send(operation);
  }

  /** Without what a later tap has replaced by then. */
  private heat(printerId: number, heats: readonly Heat[], send: (heat: Heat) => Promise<unknown>): Promise<void> {
    const waiting = this.printers.get(printerId) ?? { wanted: new Map(), tail: Promise.resolve() };
    this.printers.set(printerId, waiting);
    for (const heat of heats) waiting.wanted.set(heat.heater, heat);
    const work = waiting.tail.then(async () => {
      const failures: unknown[] = [];
      for (const heat of heats) {
        if (waiting.wanted.get(heat.heater) !== heat) continue;
        waiting.wanted.delete(heat.heater);
        // Each heater is switched off, whatever became of the other; but a material is not half heated for.
        if (failures.length && heat.celsius > 0) continue;
        await send(heat).catch((error) => failures.push(error));
      }
      if (failures.length) throw failures[0];
    });
    waiting.tail = work.catch(() => undefined);
    return work;
  }
}
