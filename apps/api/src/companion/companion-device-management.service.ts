import type { CompanionDeviceChanges, CompanionDeviceRecord } from '@attraccess/application-models';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { COMPANION_DEVICE_STORE, CompanionNameTakenError, type CompanionDeviceStore } from './companion-device.port';
import { CompanionGatewayService } from './companion-gateway.service';

/** What an administrator changes on a PC, and what the PC is told about it: the same for every way in. */
@Injectable()
export class CompanionDeviceManagementService {
  constructor(
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
    private readonly gateway: CompanionGatewayService,
  ) {}

  /** A connected PC is told only what is different now. */
  async update(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord> {
    const device = await this.require(id);
    const updated = await this.devices.updateDevice(id, changes).catch((error: unknown) => {
      throw error instanceof CompanionNameTakenError ? nameTaken() : error;
    });
    if (!updated) throw notFound(id);
    if (updated.name !== device.name) this.gateway.sendDeviceRenamed(id, updated.name);
    if (updated.autoLogoffSeconds !== device.autoLogoffSeconds)
      this.gateway.sendAutoLogoffChanged(id, updated.autoLogoffSeconds);
    return updated;
  }

  /** Ends the connection of the PC and forgets its token. */
  async remove(id: number): Promise<void> {
    await this.require(id);
    try {
      await this.devices.deleteDevice(id);
    } finally {
      // Afterwards, so that a PC that signs in meanwhile either is connected already or finds itself deleted. Also
      // when it failed: the PC may be gone nevertheless, and one that is not connects again.
      this.gateway.disconnectDevice(id);
    }
    this.gateway.deviceRemoved(id);
  }

  private async require(id: number): Promise<CompanionDeviceRecord> {
    const device = await this.devices.findDevice(id);
    if (!device) throw notFound(id);
    return device;
  }
}

// `text`: the device page shows it in the user's language.
const notFound = (id: number) =>
  new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: `Companion device ${id} not found`,
    text: { en: 'This device no longer exists.', de: 'Dieses Gerät gibt es nicht mehr.' },
  });

const nameTaken = () =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: 'Another PC or iPad already has this name.',
    text: {
      en: 'Another PC or iPad already has this name.',
      de: 'Ein anderer PC oder ein iPad hat bereits diesen Namen.',
    },
  });
