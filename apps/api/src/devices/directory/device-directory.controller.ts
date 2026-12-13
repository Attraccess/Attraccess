import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DeviceDetailsDto, DeviceFlowsDto, DeviceFlowsQueryDto, DeviceListDto } from './device-directory.dto';
import { DeviceDirectoryService } from './device-directory.service';

@ApiTags('Devices')
@Controller('devices')
@Auth('resources.update')
export class DeviceDirectoryController {
  constructor(private readonly directory: DeviceDirectoryService) {}

  @Get()
  @ApiOperation({
    summary: 'All devices of every provider, with their values and the flows that use them',
    description:
      'Values are kept current only while somebody asks: a page that shows them repeats the request at least every 20 seconds.',
    operationId: 'devicesGetAll',
  })
  @ApiResponse({ status: 200, type: DeviceListDto })
  getAll(): Promise<DeviceListDto> {
    return this.directory.list();
  }

  /** Not `devices/:provider/:deviceId`: that is where the definition of a self-defined device is (`devices/custom/:id`). */
  @Get(':provider/:deviceId/details')
  @ApiOperation({
    summary: 'One device with its parts, values, events and actions',
    description: 'A page that shows the values repeats the request at least every 20 seconds.',
    operationId: 'devicesGetOne',
  })
  @ApiResponse({ status: 200, type: DeviceDetailsDto })
  @ApiResponse({ status: 404, description: 'There is no such device, and no flow names it' })
  async getOne(@Param('provider') provider: string, @Param('deviceId') deviceId: string): Promise<DeviceDetailsDto> {
    const device = await this.directory.details({ provider, deviceId });
    if (!device) throw new NotFoundException('There is no such device.');
    return device;
  }

  @Get(':provider/:deviceId/flows')
  @ApiOperation({
    summary: 'The flows that use a device, or one of its parts, states, events or actions',
    description: 'Switched-off flows and global flows are included. Empty for a device nobody uses or knows.',
    operationId: 'devicesGetFlows',
  })
  @ApiResponse({ status: 200, type: DeviceFlowsDto })
  getFlows(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Query() query: DeviceFlowsQueryDto,
  ): Promise<DeviceFlowsDto> {
    return this.directory.flowsUsing({ provider, deviceId }, query);
  }
}
