import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ResourceListVisible } from '../../resources/visibility/resource-list-visible.interceptor';
import { ResourceDevicesDto } from './device-directory.dto';
import { ResourceDevicesService } from './resource-devices.service';

@ApiTags('Devices')
@ResourceListVisible()
@Controller('resources/:resourceId/devices')
@Auth('resources.update')
export class ResourceDevicesController {
  constructor(private readonly devices: ResourceDevicesService) {}

  @Get()
  @ApiOperation({
    summary: "The devices the resource's flows use",
    description:
      'Switched-off flows count, global flows do not. A page that shows the values repeats the request at least every 20 seconds.',
    operationId: 'resourceDevicesGetAll',
  })
  @ApiParam({ name: 'resourceId', type: Number })
  @ApiResponse({ status: 200, type: ResourceDevicesDto })
  @ApiResponse({ status: 404, description: 'There is no such resource, or it is hidden' })
  getAll(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<ResourceDevicesDto> {
    return this.devices.list(resourceId);
  }
}
