// One action on one part of a Shelly, as a flow or an administrator asked for it. It is said to the device once and
// never repeated, not even when nobody knows whether it arrived: a toggle done twice is no toggle.
import { Inject, Injectable } from '@nestjs/common';
import type { DeviceActionRequest, DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { ShellySessionService } from '../communication/session.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { DeviceRegistryService, type IdentifiedDevice } from '../devices/registry/service';
import { componentKey, type ActionKey, type ShellyComponent } from '../state/component';
import { failedAction } from './failures';

const refused = (reason: string): DeviceActionResult => ({ outcome: 'refused', reason });

/** A Gen1 device answers with the state it is in afterwards, also when it did not follow. */
function followed(action: ActionKey, answer: unknown): boolean {
  const on = (answer as { ison?: unknown } | null)?.ison;
  return typeof on !== 'boolean' || !['on', 'off'].includes(action) || on === (action === 'on');
}

@Injectable()
export class ShellyActionService {
  constructor(
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellySessionService) private readonly sessions: ShellySessionService,
  ) {}

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    const device = await this.registry.findByHardwareId(request.deviceId);
    if (!device) return refused('This Shelly no longer exists.');
    const component = device.components.find((candidate) => componentKey(candidate) === request.part);
    if (!component) return refused(`The Shelly "${device.name}" has no part ${request.part}.`);
    const action = component.actions.find((key) => key === request.action);
    if (!action) return refused(`The part ${request.part} of "${device.name}" cannot do ${request.action}.`);
    return this.run(device, component, action, request.arguments[action]);
  }

  private async run(
    device: IdentifiedDevice,
    component: ShellyComponent,
    action: ActionKey,
    value: unknown,
  ): Promise<DeviceActionResult> {
    let asked = false;
    try {
      const data = await this.credentials.withCredentials(device, (credentials) =>
        this.sessions.use(device, credentials, (session) => {
          asked = true;
          return session.act(component, action, value);
        }),
      );
      return followed(action, data)
        ? { outcome: 'confirmed', data }
        : { outcome: 'rejected', reason: 'The Shelly answered, but did not switch.', data };
    } catch (error) {
      return failedAction(error, asked);
    }
  }
}
