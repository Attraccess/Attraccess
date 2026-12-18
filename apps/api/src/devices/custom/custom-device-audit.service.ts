import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type { DeviceActionOutcome } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { cutText } from './cut-text';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';

export interface TestedAction {
  kind: CustomDeviceProviderKey;
  /** Null: the device was not saved yet. */
  deviceId: string | null;
  deviceName: string;
  actionName: string;
  /** The server or topic, without a login. */
  target: string;
  outcome: DeviceActionOutcome;
}

/** What the audit log says about a saved device: how many of each part it has. */
export interface SavedDevice {
  id: string;
  kind: CustomDeviceProviderKey;
  name: string;
  parts: { connections: number; states: number; events: number; actions: number };
}

/** The audit log takes one line of at most 256 characters. */
const line = (text: string): string => {
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/[\x00-\x1f]+/g, ' ');
  return plain.length <= 256 ? plain : `${cutText(plain, 253)}...`;
};

/** What administrators do with HTTP and MQTT devices, for the audit log. */
@Injectable()
export class CustomDeviceAuditService {
  constructor(@Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder) {}

  async saved(
    what: 'created' | 'updated' | 'deleted',
    { id, kind, name, parts }: SavedDevice,
    actor: AuditActor,
  ): Promise<void> {
    await this.audit.record({
      domain: 'administration',
      action: `custom_device.${what}`,
      actor,
      subject: { type: 'custom-device', id: auditSubjectKeyId(id) },
      details: {
        deviceId: id,
        deviceKind: kind,
        deviceName: line(name),
        connections: parts.connections,
        states: parts.states,
        events: parts.events,
        actions: parts.actions,
      },
    });
  }

  async actionTested(tested: TestedAction, actor: AuditActor): Promise<void> {
    const { kind, deviceId, deviceName, actionName, target, outcome } = tested;
    await this.audit.record({
      domain: 'administration',
      action: 'custom_device.action_tested',
      actor,
      subject: { type: 'custom-device', id: auditSubjectKeyId(deviceId ?? 'unsaved') },
      outcome: outcome === 'confirmed' || outcome === 'sent' ? 'succeeded' : 'failed',
      details: {
        ...(deviceId === null ? {} : { deviceId }),
        deviceKind: kind,
        deviceName: line(deviceName),
        actionName: line(actionName),
        target: line(target),
        actionOutcome: outcome,
      },
    });
  }
}
