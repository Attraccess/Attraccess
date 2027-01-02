// The devices a resource's own flows use, for the tile on its page. What a node names and nobody has is said, too.
import { Inject, Injectable } from '@nestjs/common';
import type { DeviceRef } from '../model/node-config';
import type { ResourceDeviceDto, ResourceDeviceNodeDto, ResourceDevicesDto } from './device-directory.dto';
import { DEVICE_FLOW_LOOKUP, type DeviceFlowLookup } from './device-flow-lookup.port';
import { DeviceLookupService, type FoundDevice } from './device-lookup.service';
import { DevicePresenterService, nodeUse } from './device-presenter.service';
import { DeviceViewService, type View } from './device-view.service';
import { missingIn, useOf, usesByDevice, type NodeUse } from './node-use';

type UsedDevice = { device: DeviceRef; uses: NodeUse[]; found: FoundDevice };

@Injectable()
export class ResourceDevicesService {
  constructor(
    private readonly lookup: DeviceLookupService,
    private readonly view: DeviceViewService,
    private readonly present: DevicePresenterService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly flows: DeviceFlowLookup,
  ) {}

  async list(resourceId: number): Promise<ResourceDevicesDto> {
    // A stopped flow does nothing with its devices; the page says that it is stopped.
    const nodes = (await this.flows.findDeviceNodes({ resourceId })).filter(({ flow }) => !flow.stopped);
    const uses = nodes.map(useOf);
    const used = await Promise.all(
      usesByDevice(uses).map(async (entry) => ({ ...entry, found: await this.lookup.find(entry.device) })),
    );
    await this.view.look(used.filter(({ found }) => found.description).map(viewOf));
    const pictures = await this.present.pictures(
      used.map(({ device, found }) => ({ device, description: found.description })),
    );
    const replaced = await Promise.all(
      used.map(({ device, found }) => this.lookup.replacedAttention(device, found.description)),
    );
    return {
      devices: used.map((entry, index) => {
        const shown = this.device(entry);
        return { ...shown, attention: [...shown.attention, ...replaced[index]], picture: pictures[index] };
      }),
    };
  }

  private device({ device, uses, found: { description, missing } }: UsedDevice): Omit<ResourceDeviceDto, 'picture'> {
    const nodes = uses.map((use): ResourceDeviceNodeDto => {
      const { id, type, flow } = use.node;
      return {
        flowId: flow.id,
        flowName: flow.name,
        flowEnabled: flow.enabled,
        nodeId: id,
        type,
        ...nodeUse(use),
        missing: missing ?? missingIn(description, use),
      };
    });
    return {
      ...this.present.summary(device, description),
      missing: nodes.find((node) => node.missing !== null)?.missing ?? null,
      values: description ? this.present.usedValues(device, description, uses) : [],
      nodes,
    };
  }
}

function viewOf({ device, uses }: UsedDevice): View {
  const states = uses.flatMap(({ parts, state }) => (state && parts[0] ? [{ part: parts[0], state }] : []));
  return { ...device, focus: states };
}
