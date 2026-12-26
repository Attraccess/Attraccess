import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DeviceInterruptionDto, SaveDeviceInterruptionDto } from '../desired-state/device-interruption.dto';
import { DeviceInterruptionService } from '../desired-state/device-interruption.service';
import { DeviceDetailsDto, DeviceFlowsDto, DeviceFlowsQueryDto, DeviceListDto } from './device-directory.dto';
import { DeviceDirectoryService } from './device-directory.service';
import {
  DeviceActionRunDto,
  DeviceStateReadDto,
  ReadDeviceStateDto,
  RenameDeviceDto,
  RunDeviceActionDto,
} from './device-management.dto';
import { DeviceManagementService } from './device-management.service';
import { auditActorOf } from '../../audit/recorder/audit-event';

/** What the person holds, for the permissions a provider asks for on top of the one of the controller. */
const held = ({ user }: AuthenticatedRequest): ReadonlySet<string> => user?.effectivePermissions ?? new Set<string>();

@ApiTags('Devices')
@Controller('devices')
@Auth('resources.update')
export class DeviceDirectoryController {
  constructor(
    private readonly directory: DeviceDirectoryService,
    private readonly management: DeviceManagementService,
    private readonly interruptions: DeviceInterruptionService,
  ) {}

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

  /** Not `devices/:provider/:deviceId`: that is where the definitions of HTTP and MQTT devices are (`devices/http/:id`, `devices/mqtt/:id`). */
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

  @Get(':provider/:deviceId/interruption')
  @ApiOperation({
    summary: 'What Attraccess does with a device after an interruption, and what it remembers of it',
    description:
      'Attraccess remembers what flows set last on a device and puts it back when the device returns after a power cut or a lost connection.',
    operationId: 'devicesGetInterruption',
  })
  @ApiResponse({ status: 200, type: DeviceInterruptionDto })
  @ApiResponse({ status: 404, description: 'There is no such device' })
  getInterruption(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
  ): Promise<DeviceInterruptionDto> {
    return this.interruptions.get({ provider, deviceId });
  }

  @Put(':provider/:deviceId/interruption')
  @ApiOperation({
    summary: 'Choose what Attraccess does with a device after an interruption',
    description: 'Counts from the next interruption on; nothing is sent to the device now.',
    operationId: 'devicesSaveInterruption',
  })
  @ApiResponse({ status: 200, type: DeviceInterruptionDto })
  @ApiResponse({ status: 404, description: 'There is no such device' })
  saveInterruption(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() { mode }: SaveDeviceInterruptionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<DeviceInterruptionDto> {
    return this.interruptions.save({ provider, deviceId }, mode, auditActorOf(req.user));
  }

  @Post(':provider/:deviceId/actions')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Try one action of a device',
    description:
      'It really happens, once, and is written to the audit log. An action with a `guard` is refused unless `confirmed` is true.',
    operationId: 'devicesRunAction',
  })
  @ApiResponse({ status: 200, type: DeviceActionRunDto })
  @ApiResponse({ status: 400, description: 'An argument does not fit, or a guarded action was not confirmed' })
  @ApiResponse({ status: 403, description: 'The provider asks for a permission the person does not have' })
  @ApiResponse({ status: 404, description: 'There is no such device or action' })
  runAction(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() body: RunDeviceActionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<DeviceActionRunDto> {
    return this.management.runAction({ provider, deviceId }, body, auditActorOf(req.user), held(req));
  }

  @Post(':provider/:deviceId/read')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Ask the device for one value now',
    description: 'Only for a state that is `readable`; others answer what was last reported.',
    operationId: 'devicesReadState',
  })
  @ApiResponse({ status: 200, type: DeviceStateReadDto })
  @ApiResponse({ status: 403, description: 'The provider asks for a permission the person does not have' })
  @ApiResponse({ status: 404, description: 'There is no such device or state' })
  readState(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() body: ReadDeviceStateDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<DeviceStateReadDto> {
    return this.management.readState({ provider, deviceId }, body.part, body.state, held(req));
  }

  @Patch(':provider/:deviceId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Rename a device that can be renamed', operationId: 'devicesRename' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: 'The device cannot be renamed here' })
  async rename(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() body: RenameDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.management.rename({ provider, deviceId }, body.name, auditActorOf(req.user), held(req));
  }

  @Delete(':provider/:deviceId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a device that can be deleted', operationId: 'devicesDeleteOne' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: 'The device cannot be deleted here' })
  async deleteOne(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.management.remove({ provider, deviceId }, auditActorOf(req.user), held(req));
  }
}
