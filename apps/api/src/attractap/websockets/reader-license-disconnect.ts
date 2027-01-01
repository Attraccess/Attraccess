import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { LicenseModuleType, LicenseService } from '../../license/license.service';
import { isModuleAvailable } from '../../license/module-available';
import { LICENSE_KEY_CHANGED_EVENT } from '../../settings/constants';
import { PairingService } from '../security/pairing.service';
import { LegacyFirmwareUpdateService } from './legacy-firmware-update.service';
import { AttractapGateway } from './websocket.gateway';
import { WebsocketService } from './websocket.service';

/**
 * Ends every reader connection of this instance when the Attractap module goes missing (switched off, or the license no
 * longer includes it). The license event fires on every API instance, also for changes made elsewhere and for expiry.
 * New connections are refused by the gateway; pairings, cards and settings stay, so readers come back on their own.
 */
@Injectable()
export class ReaderLicenseDisconnect {
  private readonly logger = new Logger(ReaderLicenseDisconnect.name);

  constructor(
    private readonly licenseService: LicenseService,
    private readonly websocketService: WebsocketService,
    private readonly gateway: AttractapGateway,
    private readonly pairing: PairingService,
    private readonly legacyFirmwareUpdate: LegacyFirmwareUpdateService,
  ) {}

  @OnEvent(LICENSE_KEY_CHANGED_EVENT)
  async onLicenseChanged(): Promise<void> {
    // A license that cannot be checked throws: the readers stay connected.
    if (await isModuleAvailable(this.licenseService, LicenseModuleType.ATTRACTAP)) return;

    this.pairing.closeConnections();
    this.legacyFirmwareUpdate.closeConnections();
    const sockets = Array.from(this.websocketService.sockets.values());
    if (sockets.length === 0) return;
    this.logger.log(`The Attractap module is not available, disconnecting ${sockets.length} reader connection(s)`);
    const readerIds = new Set(sockets.flatMap((socket) => (socket.readerId ? [socket.readerId] : [])));
    for (const readerId of readerIds) await this.gateway.disconnectReader(readerId);
    for (const socket of sockets) if (!socket.readerId) socket.terminate();
  }
}
