// Puts devices and the nodes that use them into the API's words.
import type { DeviceDescription, DeviceHealth, DevicePart, DeviceState } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { DeviceWatchService } from '../device-watch.service';
import { partOf, stateOf } from '../model/device-model';
import type { DeviceRef } from '../model/node-config';
import { shownHealth } from '../model/shown-health';
import { DevicePictureService } from '../pictures/device-picture.service';
import type { DeviceFlowWithNodesDto, DeviceNodeUseDto } from './device-directory.dto';
import { DeviceLookupService } from './device-lookup.service';
import type { DevicePartDto, DeviceSummaryDto, DeviceValueDto } from './device-model.dto';
import { DeviceViewService } from './device-view.service';
import type { NodeUse } from './node-use';

export const nodeUse = ({ label, parts, state, event, action }: NodeUse): DeviceNodeUseDto => ({
  label,
  parts,
  state,
  event,
  action,
});

/** The flows of the nodes, each once. */
export function flowsOf(uses: readonly NodeUse[]): DeviceFlowWithNodesDto[] {
  const flows = new Map<number, DeviceFlowWithNodesDto>();
  for (const use of uses) {
    const { id, type, flow } = use.node;
    const entry = flows.get(flow.id) ?? { ...flow, nodes: [] };
    entry.nodes.push({ id, type, ...nodeUse(use) });
    flows.set(flow.id, entry);
  }
  return [...flows.values()];
}

/** What a device does comes before what only concerns it as a whole, such as whether it can be reached. */
const mainPartsFirst = ({ parts }: DeviceDescription): DevicePart[] =>
  [...parts].sort((a, b) => Number(a.secondary ?? false) - Number(b.secondary ?? false));

@Injectable()
export class DevicePresenterService {
  constructor(
    private readonly lookup: DeviceLookupService,
    private readonly devices: DeviceWatchService,
    private readonly view: DeviceViewService,
    private readonly devicePictures: DevicePictureService,
  ) {}

  /** `description`: null for a device that is missing. */
  summary(device: DeviceRef, description: DeviceDescription | null): Omit<DeviceSummaryDto, 'picture'> {
    return {
      provider: device.provider,
      providerName: this.lookup.nameOf(device.provider),
      id: device.deviceId,
      name: description?.name ?? this.devices.model(device.provider, device.deviceId)?.name ?? device.deviceId,
      ...(description?.kind ? { kind: description.kind } : {}),
      health: this.health(device, description),
      removable: description?.removable ?? false,
      renamable: description?.renamable ?? false,
      attention: description?.attention ?? [],
      features: description?.features ?? [],
    };
  }

  /** The pictures of each device, in the order given; fetching what is missing does not hold up the answer. */
  pictures(devices: readonly { device: DeviceRef; description: DeviceDescription | null }[]) {
    return this.devicePictures.views(
      devices.map(({ device, description }) => ({ ...device, picture: description?.picture })),
    );
  }

  /** A provider may learn how a device is only by observing it. */
  private health(device: DeviceRef, description: DeviceDescription | null): DeviceHealth {
    // A description that was just asked for and knows how the device is is the newest word on it.
    if (description && description.health.state !== 'unknown') return description.health;
    return shownHealth(description, this.devices.model(device.provider, device.deviceId));
  }

  values(device: DeviceRef, description: DeviceDescription): DeviceValueDto[] {
    return mainPartsFirst(description).flatMap((part) => part.states.map((state) => this.value(device, part, state)));
  }

  /** The values the nodes use, each once. */
  usedValues(device: DeviceRef, description: DeviceDescription, uses: readonly NodeUse[]): DeviceValueDto[] {
    const values = new Map<string, DeviceValueDto>();
    for (const { parts, state: key } of uses) {
      const part = partOf(description, parts[0] ?? '');
      const state = part && key && stateOf(description, part.key, key);
      if (part && state) values.set(JSON.stringify([part.key, key]), this.value(device, part, state));
    }
    return [...values.values()];
  }

  parts(device: DeviceRef, description: DeviceDescription): DevicePartDto[] {
    return mainPartsFirst(description).map((part) => ({
      ...part,
      // Where a message holds something is between the provider and Attraccess.
      states: part.states.map(({ mqtt: _mqtt, ...state }) => ({
        ...state,
        reading: this.view.reading(device, part.key, state),
      })),
      actions: part.actions.map(({ mqtt: _mqtt, ...action }) => action),
    }));
  }

  private value(device: DeviceRef, part: DevicePart, state: DeviceState): DeviceValueDto {
    return {
      part: part.key,
      partName: part.name,
      state: state.key,
      name: state.name,
      type: state.type,
      unit: state.unit ?? null,
      options: state.options ?? [],
      reading: this.view.reading(device, part.key, state),
    };
  }
}
