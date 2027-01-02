export class SerialAdmissionRejected extends Error {
  constructor(readonly reason: unknown) {
    super('RTU admission rejected before transmission');
  }
}
export class ModbusTransportError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const REFUSED_CODES = ['modbus_queue_full', 'modbus_configuration_changed'];

/**
 * The transport refused the request before its first byte. Servers have no fault text for these reasons and clear only
 * the faults they know, so they are reported to them as a plain failed read or write.
 */
export const refusedBeforeTransmission = (error: unknown): boolean =>
  error instanceof ModbusTransportError && REFUSED_CODES.includes(error.code);
