// What an administrator sees and chooses on the device page about the time after an interruption.
import type { DeviceActionOutcome, DevicePart, DeviceDescription, DeviceText } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { auditedLine } from '../audited-line';
import { DeviceLookupService } from '../directory/device-lookup.service';
import { partOf } from '../model/device-model';
import type { DeviceRef } from '../model/node-config';
import { DESIRED_STATE_STORE, type DesiredStateStore, type DeviceInterruptionMode } from './desired-state-store.port';
import type { DeviceInterruptionDto } from './device-interruption.dto';
import { isRestorable, outlook } from './state-effects';

/** What stands for a name while the device cannot be described. */
const asText = (key: string): DeviceText => ({ en: key, de: key });
const actionName = (part: DevicePart | null, key: string) =>
  part?.actions.find((action) => action.key === key)?.name ?? asText(key);

@Injectable()
export class DeviceInterruptionService {
  constructor(
    @Inject(DESIRED_STATE_STORE) private readonly store: DesiredStateStore,
    private readonly lookup: DeviceLookupService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async get(device: DeviceRef): Promise<DeviceInterruptionDto> {
    const [description, { mode, lastRestore }, entries] = await Promise.all([
      this.find(device),
      this.store.interruption(device),
      this.store.entries(device),
    ]);
    // While the device cannot be described, what is written down shows that it has such an action.
    const canRestore = description
      ? description.parts.some(({ actions }) => actions.some(isRestorable))
      : entries.length > 0;
    return {
      isRestorable: canRestore,
      mode,
      states: outlook(entries, description).remembered.map(({ part: key, state, value, entry }) => {
        const part = partOf(description, key);
        const reported = part?.states.find((one) => one.key === state);
        return {
          part: key,
          partName: part?.name ?? asText(key),
          state,
          name: reported?.name ?? actionName(part, entry.action),
          type: reported?.type ?? null,
          unit: reported?.unit ?? null,
          options: reported?.options ?? [],
          value,
        };
      }),
      lastRestore: lastRestore && {
        at: lastRestore.at,
        results: lastRestore.results.map(({ part: key, action, outcome }) => {
          const part = partOf(description, key);
          return {
            part: key,
            partName: part?.name ?? asText(key),
            action,
            name: actionName(part, action),
            outcome: outcome as DeviceActionOutcome,
          };
        }),
      },
    };
  }

  /** A device that takes the place of another in flows is treated as that one was, unless somebody chose already. */
  async takeOver(from: DeviceRef, to: DeviceRef, actor: AuditActor): Promise<void> {
    const [{ mode }, own] = await Promise.all([this.store.interruption(from), this.store.interruption(to)]);
    if (mode !== 'restore' && own.mode === 'restore') await this.save(to, mode, actor);
  }

  /** Counts from the next interruption on; nothing is sent now. */
  async save(device: DeviceRef, mode: DeviceInterruptionMode, actor: AuditActor): Promise<DeviceInterruptionDto> {
    const description = await this.find(device);
    const before = await this.store.interruption(device);
    if (before.mode !== mode) {
      await this.store.saveMode(device, mode);
      await this.audit.record({
        domain: 'administration',
        action: 'device.interruption_updated',
        actor,
        subject: { type: 'device', id: auditSubjectKeyId(`${device.provider}/${device.deviceId}`) },
        details: {
          provider: auditedLine(device.provider),
          deviceId: auditedLine(device.deviceId),
          deviceName: auditedLine(description?.name ?? device.deviceId),
          afterInterruption: mode,
          previousAfterInterruption: before.mode,
        },
      });
    }
    return this.get(device);
  }

  /** Null while nobody can say now what the device is; throws when there is none. */
  private async find(device: DeviceRef): Promise<DeviceDescription | null> {
    const { description, missing } = await this.lookup.find(device);
    if (missing === 'device_missing' || missing === 'provider_missing')
      throw new NotFoundException('There is no such device.');
    return description;
  }
}
