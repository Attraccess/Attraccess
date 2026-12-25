import { posix } from 'node:path';
import { type ModbusConnection, modbusHostIdentity } from '../../../../modbus/model';
import { monotonicNow } from '../../monotonic-clock';
import { Bus, buses, quarantineBus } from './bus-recovery';
import { ModbusException, rtuFrame, validateRequest, validateResponse } from '../protocol/protocol';
import { serialExchange } from './serial';
import { tcpExchange } from './tcp';
import {
  BusRecovery,
  ModbusTransport,
  READ_FUNCTION_CODES,
  RTU_READ_RETRIES,
  RTU_RETRY_QUIET_MAX_MS,
  SerialExchange,
  TransactionAdmission,
} from './contracts';
import { ModbusTransportError, SerialAdmissionRejected } from './errors';
import { deadline, rtuPayload } from './framing';

/**
 * One FIFO per bus, including all unit IDs. Failed writes are never replayed; a failed RTU read is repeated
 * (`readRetries`) before the bus is quarantined, so a single disturbed frame does not take the whole bus down.
 */
export class QueuedModbusTransport implements ModbusTransport {
  private transaction = 0;
  constructor(
    private readonly connection: ModbusConnection,
    private readonly serial: SerialExchange = serialExchange,
    private readonly readRetries = RTU_READ_RETRIES,
  ) {}
  /**
   * A retry may only use the bus once the failed exchange released it, and after a short quiet period in which a late
   * reply can still arrive (the next exchange discards it). The bus queue, including shutoff writes, waits meanwhile.
   * False when the exchange never settles.
   */
  private async settledForRetry(teardown: Promise<unknown> | undefined): Promise<boolean> {
    const teardownLimit = Math.max(this.connection.timeoutMs, this.connection.reconnectMs);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stuck = Symbol('stuck');
    const outcome = await Promise.race([
      teardown,
      new Promise((resolve) => (timer = setTimeout(() => resolve(stuck), teardownLimit))),
    ]);
    clearTimeout(timer);
    if (outcome === stuck) return false;
    await new Promise((resolve) => setTimeout(resolve, Math.min(this.connection.timeoutMs, RTU_RETRY_QUIET_MAX_MS)));
    return true;
  }

  request(unit: number, pdu: Buffer, isCurrent?: TransactionAdmission): Promise<Buffer> {
    try {
      validateRequest(unit, pdu);
    } catch (error) {
      return Promise.reject(error);
    }
    const key =
      this.connection.transport === 'tcp'
        ? `tcp:${modbusHostIdentity(this.connection.host)}:${this.connection.port}`
        : `rtu:${posix.normalize(this.connection.path).replace(/\/$/, '')}`;
    let bus = buses.get(key);
    if (!bus) {
      let markQuarantined!: Bus['markQuarantined'];
      const quarantine = new Promise<ModbusTransportError>((resolve) => {
        markQuarantined = resolve;
      });
      bus = { tail: Promise.resolve(), pending: 0, retryAt: 0, quarantine, markQuarantined };
      buses.set(key, bus);
    }
    const queue = bus;
    // Only an idempotent read may probe the bus back to life; a failed write may have reached the device.
    const recovery = (): BusRecovery | undefined =>
      READ_FUNCTION_CODES.has(pdu[0])
        ? {
            delayMs: Math.max(2 * this.connection.timeoutMs, this.connection.reconnectMs),
            probe: async () => {
              if (isCurrent && !isCurrent()) throw new Error('Modbus configuration changed before recovery');
              const connection = this.connection;
              if (connection.transport !== 'rtu') throw new Error('only RTU buses are probed');
              const abort = new AbortController();
              const operation = this.serial(connection, rtuFrame(unit, pdu), abort.signal, isCurrent);
              const teardown = operation.catch(() => undefined);
              try {
                const frame = await deadline(operation, connection.timeoutMs, () => abort.abort());
                validateResponse(pdu, rtuPayload(frame, unit));
              } finally {
                await teardown;
              }
            },
          }
        : undefined;
    if (queue.quarantined) {
      // Keep the endpoint quarantined, but let a current read supply corrected framing/unit/map.
      // A failed write has no recovery and must never be made recoverable by a later read.
      if (queue.recovery && (!isCurrent || isCurrent())) queue.recovery = recovery() ?? queue.recovery;
      return Promise.reject(queue.quarantined);
    }
    if (queue.pending >= this.connection.queueLimit)
      return Promise.reject(new ModbusTransportError('modbus_queue_full', 'Modbus queue full'));
    queue.pending++;
    const work = queue.tail.then(async () => {
      const delay = queue.retryAt - monotonicNow();
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (queue.quarantined) throw queue.quarantined;
      if (isCurrent && !isCurrent())
        throw new ModbusTransportError(
          'modbus_configuration_changed',
          'Modbus configuration changed before transaction',
        );
      let retries = READ_FUNCTION_CODES.has(pdu[0]) ? this.readRetries : 0;
      for (;;) {
        let teardown: Promise<unknown> | undefined;
        try {
          let response: Buffer;
          if (this.connection.transport === 'tcp')
            response = await tcpExchange(this.connection, ++this.transaction & 0xffff, unit, pdu, isCurrent);
          else {
            const abort = new AbortController();
            const operation = this.serial(this.connection, rtuFrame(unit, pdu), abort.signal, isCurrent);
            // The public deadline is bounded, but the bus remains owned until teardown settles.
            teardown = operation.catch(() => undefined);
            const finalAttempt = retries === 0;
            const frame = await deadline(operation, this.connection.timeoutMs, () => {
              if (finalAttempt) quarantineBus(queue, 'Modbus RTU request timed out; bus quarantined', recovery());
              abort.abort();
            });
            response = rtuPayload(frame, unit);
          }
          return validateResponse(pdu, response);
        } catch (error) {
          if (error instanceof SerialAdmissionRejected) throw error.reason;
          // A valid exception response completes a transaction. Every other RTU failure is ambiguous: a read is
          // repeated first, and then the bus fails closed.
          if (this.connection.transport === 'rtu' && !(error instanceof ModbusException)) {
            if (retries > 0 && (!isCurrent || isCurrent()) && (await this.settledForRetry(teardown))) {
              retries--;
              continue;
            }
            quarantineBus(
              queue,
              `Modbus RTU bus quarantined: ${error instanceof Error ? error.message : 'ambiguous transaction'}`,
              recovery(),
            );
          }
          queue.retryAt = monotonicNow() + this.connection.reconnectMs;
          throw error;
        } finally {
          await teardown;
        }
      }
    });
    queue.tail = work
      .catch(() => undefined)
      .finally(async () => {
        queue.pending--;
        if (queue.pending === 0) {
          const delay = queue.retryAt - monotonicNow();
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
          if (queue.pending === 0 && !queue.quarantined) buses.delete(key);
        }
      });
    // Wake queued callers on quarantine even if a broken exchange never finishes teardown.
    return Promise.race([
      work,
      queue.quarantine.then((error) => {
        throw error;
      }),
    ]);
  }
}

export { serialExchange } from './serial';

export { type ModbusTransport, type SerialExchange } from './contracts';

export { ModbusTransportError } from './errors';
