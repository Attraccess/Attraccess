// What the "Switch to Zigbee" steps of the frontend ask of this plugin: the Zigbee radio of a Shelly and the link to the
// Zigbee2MQTT device it became. The frontend talks to the Zigbee2MQTT plugin itself; the two plugins stay apart.
import { Auth, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { DeviceRegistryService, type IdentifiedDevice } from '../devices/registry/service';
import { ShellyZigbeeLinkDto } from './dto';
import { refusal, zigbeeFailure, zigbeeProblemOf, type ZigbeeProblem } from './failures';
import { linkOf, zigbeeAddressOf, type ZigbeeLink } from './link';
import { ShellyZigbeeService } from './service';

export interface ShellyZigbeeState {
  name: string;
  ipAddress: string;
  /** Whether the device answers over Wi-Fi now. */
  reachable: boolean;
  /** Why it does not. */
  problem: ZigbeeProblem | null;
  /** False without a Zigbee radio; null when that is not known. */
  radio: boolean | null;
  enabled: boolean;
  networkState: string | null;
  /** The Zigbee address it most likely has, derived from its MAC address. */
  address: string;
  link: ZigbeeLink | null;
}

@NotAnMcpTool('Device commissioning: moves a Shelly between Wi-Fi and Zigbee')
@Auth('resources.update')
@Controller('shelly/zigbee/:hardwareId')
export class ShellyZigbeeController {
  constructor(
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(ShellyZigbeeService) private readonly zigbee: ShellyZigbeeService,
  ) {}

  private async require(hardwareId: string): Promise<IdentifiedDevice> {
    const device = await this.registry.findByHardwareId(hardwareId);
    if (!device) throw new NotFoundException(`device ${hardwareId} not found`);
    return device;
  }

  private async call<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      throw zigbeeFailure(error);
    }
  }

  @Get()
  async state(@Param('hardwareId') hardwareId: string): Promise<ShellyZigbeeState> {
    const device = await this.require(hardwareId);
    const known = {
      name: device.name,
      ipAddress: device.ipAddress,
      address: zigbeeAddressOf(device.hardwareId),
      link: device.zigbeeLink,
    };
    try {
      const config = await this.zigbee.config(device);
      return {
        ...known,
        reachable: true,
        problem: null,
        radio: config !== null,
        enabled: config?.enabled === true,
        networkState: config?.enabled ? await this.zigbee.networkState(device) : null,
      };
    } catch (error) {
      return {
        ...known,
        reachable: false,
        problem: zigbeeProblemOf(error),
        radio: device.zigbeeRadio,
        enabled: false,
        networkState: null,
      };
    }
  }

  @Post('enable')
  @HttpCode(200)
  async enable(@Param('hardwareId') hardwareId: string): Promise<{ restarted: boolean }> {
    const device = await this.require(hardwareId);
    return this.call(() => this.zigbee.setEnabled(device, true));
  }

  @Post('disable')
  @HttpCode(200)
  async disable(@Param('hardwareId') hardwareId: string): Promise<{ restarted: boolean }> {
    const device = await this.require(hardwareId);
    return this.call(() => this.zigbee.setEnabled(device, false));
  }

  @Post('steer')
  @HttpCode(204)
  async steer(@Param('hardwareId') hardwareId: string): Promise<void> {
    const device = await this.require(hardwareId);
    await this.call(() => this.zigbee.startSteering(device));
  }

  @Put('link')
  @HttpCode(204)
  async link(@Param('hardwareId') hardwareId: string, @Body() body: ShellyZigbeeLinkDto): Promise<void> {
    const link = linkOf(body);
    if (!link) throw new BadRequestException('deviceId has to be a Zigbee address, parts a map of part keys');
    const device = await this.require(hardwareId);
    try {
      await this.registry.saveZigbeeLink(device.id, link);
    } catch (error) {
      if ((error as { code?: string }).code !== 'UNIQUE_VIOLATION') throw error;
      throw refusal(
        409,
        'This Zigbee device is already linked to another Shelly.',
        'Dieses Zigbee-Gerät ist bereits mit einem anderen Shelly verknüpft.',
      );
    }
  }

  @Delete('link')
  @HttpCode(204)
  async unlink(@Param('hardwareId') hardwareId: string): Promise<void> {
    const device = await this.require(hardwareId);
    await this.registry.saveZigbeeLink(device.id, null);
  }
}
