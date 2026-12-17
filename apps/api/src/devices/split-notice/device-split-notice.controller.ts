import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Delete, Get, HttpCode, Inject } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DeviceSplitNoticeDto } from './device-split-notice.dto';
import { DEVICE_SPLIT_NOTICE_STORE, type DeviceSplitNoticeStore } from './device-split-notice.port';

/** Registered before the device directory: `devices/split-notice` must not be read as a provider. */
@ApiTags('Devices')
@Controller('devices/split-notice')
@Auth('resources.update')
export class DeviceSplitNoticeController {
  constructor(@Inject(DEVICE_SPLIT_NOTICE_STORE) private readonly store: DeviceSplitNoticeStore) {}

  @Get()
  @ApiOperation({
    summary: 'The devices that were split into an HTTP and an MQTT device by the update',
    description: 'Stays until it is dismissed. Empty when nothing was split or the notice was dismissed.',
    operationId: 'devicesGetSplitNotice',
  })
  @ApiResponse({ status: 200, type: DeviceSplitNoticeDto })
  async get(): Promise<DeviceSplitNoticeDto> {
    const splits = await this.store.list();
    return {
      splits: splits.map(({ unresolvedNodes, ...split }) => ({
        ...split,
        ...(unresolvedNodes === null || unresolvedNodes === 0 ? {} : { unresolvedNodes }),
      })),
    };
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ summary: 'Dismiss the notice of split devices', operationId: 'devicesDismissSplitNotice' })
  @ApiResponse({ status: 204 })
  clear(): Promise<void> {
    return this.store.clear();
  }
}
