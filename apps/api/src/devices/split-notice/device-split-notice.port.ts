/** An HTTP and MQTT device that was split in two when devices became HTTP or MQTT only. */
export interface DeviceSplit {
  /** The name the device had before the split. */
  name: string;
  /** Null: the device had no HTTP part. */
  httpDeviceId: string | null;
  /** The first MQTT half; null: the device had no MQTT part. */
  mqttDeviceId: string | null;
  /** More MQTT halves: an MQTT device uses one server, so a device of several servers is split by server. */
  otherMqttDeviceIds: string[];
  /** Flow nodes that could not be told apart and stayed with the half that kept the old ID; null: none. */
  unresolvedNodes: number | null;
}

/** What the update made of devices that were both, kept until an administrator dismisses it. */
export interface DeviceSplitNoticeStore {
  /** Oldest first. */
  list(): Promise<DeviceSplit[]>;
  clear(): Promise<void>;
}

export const DEVICE_SPLIT_NOTICE_STORE = Symbol.for('attraccess.devices.split-notice-store');
