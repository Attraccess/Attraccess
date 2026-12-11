import { Auth, type AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { PluginBleError } from '@attraccess/plugins-backend-sdk';
import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { z } from 'zod';
import { validationMessages } from '../connection/validation';
import { relayAnswerSchema, relayIdSchema, scanSchema } from '../commissioning/schemas';
import { conflict } from '../fabric/errors';
import { MATTER_OPERATIONS } from '../permissions';
import { carrierReasonOf } from './carrier';
import { MatterBleService, PluginBleUnavailableError, type BleReaderView } from './service';

function parse<S extends z.ZodType>(schema: S, value: unknown, where = 'body'): z.infer<S> {
  const parsed = schema.safeParse(value);
  // Messages only: GATT bytes are never echoed back.
  if (!parsed.success) throw new BadRequestException(validationMessages(parsed.error, where));
  return parsed.data;
}

/** The typed cause of a transport failure the page explains (busy, offline, firmware, access, range), or null. */
function transportFailureCode(error: unknown): string | null {
  if (error instanceof PluginBleUnavailableError) return 'ble_unavailable';
  if (error instanceof PluginBleError) return `carrier_${carrierReasonOf(error)}`;
  return null;
}

/** A failed scan as a typed cause; anything else is thrown as it is. */
function scanFailure(error: unknown): never {
  const code = transportFailureCode(error);
  if (code === 'ble_unavailable') {
    throw conflict(code, 'This Attraccess host does not offer Bluetooth commissioning.');
  }
  if (code) throw conflict(code, 'The reader could not scan for Bluetooth devices.');
  throw error;
}

/**
 * Bluetooth commissioning (ATT-1008): the readers and the reader scan, and the upstream half of the browser relay. The
 * relay's requests go down on the `ble-relay` live topic; the tab answers here. Every call checks that the relay
 * belongs to the caller. The host's cross-site write guard refuses POSTs from websites it does not approve (Origin).
 */
@Controller('matter/commissioning/bluetooth')
export class MatterBluetoothController {
  constructor(@Inject(MatterBleService) private readonly ble: MatterBleService) {}

  /**
   * Whether this host can carry Bluetooth, and the readers open for plugins (unavailable ones stay listed). A reader
   * list that cannot be read does not make the host unavailable: the browser can still carry the link, so the answer
   * is no readers and the cause in `readersError` (a scan error code; `carrier_carrier_error` for an unknown failure,
   * which is logged by its name).
   */
  @Auth(...MATTER_OPERATIONS.commissioningBluetooth)
  @Get('readers')
  async readers(): Promise<{ available: boolean; readers: BleReaderView[]; readersError?: string }> {
    if (!this.ble.available) return { available: false, readers: [] };
    try {
      return { available: true, readers: await this.ble.listReaders() };
    } catch (error) {
      const code = transportFailureCode(error);
      if (code === null) this.ble.warnReaderListFailed(error);
      return { available: true, readers: [], readersError: code ?? 'carrier_carrier_error' };
    }
  }

  /** Scans one reader for Matter commissionable devices (at most 10 s). */
  @Auth(...MATTER_OPERATIONS.commissioningBluetooth)
  @Post('scan')
  @HttpCode(200)
  async scan(@Body() body: unknown) {
    const { readerId } = parse(scanSchema, body);
    try {
      return { devices: await this.ble.scan(readerId) };
    } catch (error) {
      return scanFailure(error);
    }
  }

  /** The tab subscribed to the relay topic: the sidecar may now send GATT requests. */
  @Auth(...MATTER_OPERATIONS.commissioningBluetooth)
  @Post('relays/:relayId/ready')
  @HttpCode(204)
  @NotAnMcpTool('Browser Bluetooth relay: only the tab that holds the GATT connection calls it')
  ready(@Param('relayId') relayId: string, @Req() request: AuthenticatedRequest): void {
    this.ble.ready(parse(relayIdSchema, relayId, 'relayId'), request.user.id);
  }

  /** The tab is still there. Missing heartbeats end the relay 10 to 12.5 s after the last one. */
  @Auth(...MATTER_OPERATIONS.commissioningBluetooth)
  @Post('relays/:relayId/heartbeat')
  @HttpCode(204)
  @NotAnMcpTool('Browser Bluetooth relay: only the tab that holds the GATT connection calls it')
  heartbeat(@Param('relayId') relayId: string, @Req() request: AuthenticatedRequest): void {
    this.ble.heartbeat(parse(relayIdSchema, relayId, 'relayId'), request.user.id);
  }

  /** A GATT answer, an indication or the lost link. */
  @Auth(...MATTER_OPERATIONS.commissioningBluetooth)
  @Post('relays/:relayId/answers')
  @HttpCode(204)
  @NotAnMcpTool('Browser Bluetooth relay: only the tab that holds the GATT connection calls it')
  answer(@Param('relayId') relayId: string, @Body() body: unknown, @Req() request: AuthenticatedRequest): void {
    this.ble.answer(parse(relayIdSchema, relayId, 'relayId'), request.user.id, parse(relayAnswerSchema, body));
  }
}
