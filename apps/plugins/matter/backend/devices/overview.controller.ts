import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Inject } from '@nestjs/common';
import type { DeviceOverviewView } from '../../shared/devices';
import { MATTER_OPERATIONS } from '../permissions';
import { MatterDeviceOverviewService } from './overview.service';

/** Every battery and every active alarm of the fabric: the Batteries tab and the chips of the device list. */
@Controller('matter')
export class MatterOverviewController {
  constructor(@Inject(MatterDeviceOverviewService) private readonly overviews: MatterDeviceOverviewService) {}

  @Auth(...MATTER_OPERATIONS.deviceOverview)
  @Get('overview')
  overview(): Promise<DeviceOverviewView> {
    return this.overviews.overview();
  }
}
