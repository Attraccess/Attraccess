import { Auth, ResourceVisible } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Inject, Param, ParseIntPipe } from '@nestjs/common';
import type { ShellyResourceDevices } from '../../resource-devices-types';
import { ShellyResourceDevicesService } from './service';

/** The resource page's Shelly tile: guarded like the Shelly page, and only for a resource the caller may see. */
@Auth('resources.update')
@Controller('shelly')
export class ShellyResourceDevicesController {
  constructor(@Inject(ShellyResourceDevicesService) private readonly devices: ShellyResourceDevicesService) {}

  @Get('resources/:id/devices')
  @ResourceVisible('id')
  list(@Param('id', ParseIntPipe) id: number): Promise<ShellyResourceDevices> {
    return this.devices.list(id);
  }
}
