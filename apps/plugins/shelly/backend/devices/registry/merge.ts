// What stays of two records of the same Shelly, for example one added again under a new IP address.
import { adminPasswordStateOf, type DeviceFields } from './device-fields';
import type { ShellyDeviceRow } from './storage';

export interface RecordMerge {
  keep: number;
  drop: number;
  fields: DeviceFields;
}

/**
 * The older record stays, with its name. The address is that of `answering`, the record the device was just reached
 * with. No credential is lost: a password or broker user only one record has goes with the one that stays.
 */
export function mergeRecords(answering: ShellyDeviceRow, other: ShellyDeviceRow): RecordMerge {
  const [kept, dropped] = answering.id < other.id ? [answering, other] : [other, answering];
  const password = [answering, other].find((row) => adminPasswordStateOf(row) === 'stored') ?? answering;
  const broker = [answering, other].find((row) => row.mqttProvisionedUsername) ?? answering;
  return {
    keep: kept.id,
    drop: dropped.id,
    fields: {
      ipAddress: answering.ipAddress,
      adminPasswordEncrypted: password.adminPasswordEncrypted,
      adminUsername: password.adminUsername,
      adminPasswordStatus: password.adminPasswordStatus,
      mqttProvisionedServerId: broker.mqttProvisionedServerId,
      mqttProvisionedUsername: broker.mqttProvisionedUsername,
      components: answering.components ?? other.components,
    },
  };
}
