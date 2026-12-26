// What an administrator sees and chooses on the device page about the time after an interruption.
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { auditedLine } from '../audited-line';
import { DeviceLookupService } from '../directory/device-lookup.service';
import type { DeviceRef } from '../model/node-config';
import { DESIRED_STATE_STORE, type DesiredStateStore, type DeviceInterruptionMode } from './desired-state-store.port';
import type { DeviceInterruptionDto, DeviceLastRestoreDto } from './device-interruption.dto';
import { isRestorable, outlook } from './state-effects';

@Injectable()
export class DeviceInterruptionService {
  constructor(
    @Inject(DESIRED_STATE_STORE) private readonly store: DesiredStateStore,
    private readonly lookup: DeviceLookupService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async get(device: DeviceRef): Promise<DeviceInterruptionDto> {
    const [{ description }, { mode, lastRestore }, entries] = await Promise.all([
      this.lookup.find(device),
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
      states: outlook(entries, description).remembered.map(({ part, state, value, entry }) => ({
        part,
        state,
        value,
        action: entry.action,
      })),
      lastRestore: lastRestore as DeviceLastRestoreDto | null,
    };
  }

  /** Counts from the next interruption on; nothing is sent now. */
  async save(device: DeviceRef, mode: DeviceInterruptionMode, actor: AuditActor): Promise<DeviceInterruptionDto> {
    const { description, missing } = await this.lookup.find(device);
    if (!description && missing === 'device_missing') throw new NotFoundException('There is no such device.');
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
        },
      });
    }
    return this.get(device);
  }
}
