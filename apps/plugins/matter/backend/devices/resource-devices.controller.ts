import { Auth, ResourceVisible } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Inject, Param, ParseIntPipe } from '@nestjs/common';
import type { MatterResourceDevices } from '../../shared/resource-devices';
import { MATTER_OPERATIONS } from '../permissions';
import { MatterResourceDevicesService } from './resource-devices.service';

/** The resource page's Matter tile (ATT-1556): the devices the resource's flows use, for a resource the caller sees. */
@Controller('matter')
export class MatterResourceDevicesController {
  constructor(@Inject(MatterResourceDevicesService) private readonly devices: MatterResourceDevicesService) {}

  @Auth(...MATTER_OPERATIONS.resourceDevices)
  @Get('resources/:id/devices')
  @ResourceVisible('id')
  list(@Param('id', ParseIntPipe) id: number): Promise<MatterResourceDevices> {
    return this.devices.list(id);
  }
}
