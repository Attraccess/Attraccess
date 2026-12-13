// Every device of every provider for the Devices page, with the flows that use it. Nothing here is stored.
import { Inject, Injectable } from '@nestjs/common';
import type { DeviceRef } from '../model/node-config';
import { DEVICE_FLOW_LOOKUP, type DeviceFlowLookup } from './device-flow-lookup.port';
import type { DeviceDetailsDto, DeviceListDto, DeviceListItemDto, DeviceFlowsDto } from './device-directory.dto';
import { DeviceLookupService, type ProviderDevices } from './device-lookup.service';
import { DevicePresenterService, flowsOf } from './device-presenter.service';
import { DeviceViewService } from './device-view.service';
import { deviceKeyOf, matches, useOf, usesByDevice, type MissingReason, type UseFilter } from './node-use';

const missingFrom = ({ provider, devices }: ProviderDevices): MissingReason =>
  devices ? 'device_missing' : provider.status === 'missing' ? 'provider_missing' : 'provider_unavailable';

@Injectable()
export class DeviceDirectoryService {
  constructor(
    private readonly lookup: DeviceLookupService,
    private readonly view: DeviceViewService,
    private readonly present: DevicePresenterService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly flows: DeviceFlowLookup,
  ) {}

  async list(): Promise<DeviceListDto> {
    const used = usesByDevice((await this.flows.findDeviceNodes({})).map(useOf));
    const keys = new Set([...this.lookup.registered(), ...used.map(({ device }) => device.provider)]);
    const providers = await Promise.all([...keys].map((key) => this.lookup.list(key)));
    const found = providers.flatMap(({ provider, devices }) =>
      (devices ?? []).map((description) => ({
        device: { provider: provider.key, deviceId: description.id },
        description,
      })),
    );
    await this.view.look(found.map(({ device }) => ({ ...device, focus: 'all' })));
    const uses = new Map(used.map((entry) => [deviceKeyOf(entry.device), entry.uses]));
    const flows = (device: DeviceRef) =>
      flowsOf(uses.get(deviceKeyOf(device)) ?? []).map(({ nodes: _nodes, ...flow }) => flow);
    const there = new Set(found.map(({ device }) => deviceKeyOf(device)));
    const reasons = new Map(providers.map((entry) => [entry.provider.key, missingFrom(entry)]));
    return {
      providers: providers.map(({ provider }) => provider),
      devices: [
        ...found.map(({ device, description }): DeviceListItemDto => ({
          ...this.present.summary(device, description),
          missing: null,
          flows: flows(device),
          values: this.present.values(device, description),
        })),
        ...used
          .filter(({ device }) => !there.has(deviceKeyOf(device)))
          .map(({ device }): DeviceListItemDto => ({
            ...this.present.summary(device, null),
            missing: reasons.get(device.provider) ?? 'provider_missing',
            flows: flows(device),
            values: [],
          })),
      ],
    };
  }

  /** Null when there is no such device and no flow names it. */
  async details(device: DeviceRef): Promise<DeviceDetailsDto | null> {
    const [{ description, missing }, { flows }] = await Promise.all([
      this.lookup.find(device),
      this.flowsUsing(device, {}),
    ]);
    if (!description && missing !== 'provider_unavailable' && flows.length === 0) return null;
    if (description) await this.view.look([{ ...device, focus: 'all' }]);
    return {
      ...this.present.summary(device, description),
      missing,
      parts: description ? this.present.parts(device, description) : [],
      flows,
    };
  }

  async flowsUsing(device: DeviceRef, filter: UseFilter): Promise<DeviceFlowsDto> {
    const nodes = await this.flows.findDeviceNodes(device);
    return { flows: flowsOf(nodes.map(useOf).filter((use) => matches(use, filter))) };
  }
}
