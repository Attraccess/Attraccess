// What stays of two records of the same Shelly, for example one added again under a new IP address.
import { adminPasswordStateOf, type DeviceFields } from './device-fields';
import type { ShellyDeviceRow } from './storage';

export interface RecordMerge {
  keep: number;
  drop: number;
  /** The record the password comes from. */
  passwordFrom: ShellyDeviceRow;
  fields: DeviceFields;
}

/**
 * The older record stays. The address is that of `answering`, the record the device was just reached with. Everything
 * else is that of `identified`, which is known to be this device: whatever held the address before may have been
 * another one, so it only fills the gaps.
 */
export function mergeRecords(answering: ShellyDeviceRow, identified: ShellyDeviceRow): RecordMerge {
  const [kept, dropped] = answering.id < identified.id ? [answering, identified] : [identified, answering];
  const password = [identified, answering].find((row) => adminPasswordStateOf(row) === 'stored') ?? identified;
  const broker = [identified, answering].find((row) => row.mqttProvisionedUsername) ?? identified;
  const linked = [identified, answering].find((row) => row.zigbeeDeviceId) ?? identified;
  return {
    keep: kept.id,
    drop: dropped.id,
    passwordFrom: password,
    fields: {
      name: identified.name,
      ipAddress: answering.ipAddress,
      adminPasswordEncrypted: password.adminPasswordEncrypted,
      adminUsername: password.adminUsername,
      adminPasswordStatus: password.adminPasswordStatus,
      mqttProvisionedServerId: broker.mqttProvisionedServerId,
      mqttProvisionedUsername: broker.mqttProvisionedUsername,
      components: identified.components ?? answering.components,
      zigbeeRadio: identified.zigbeeRadio ?? answering.zigbeeRadio,
      zigbeeDeviceId: linked.zigbeeDeviceId,
      zigbeeParts: linked.zigbeeParts,
    },
  };
}
