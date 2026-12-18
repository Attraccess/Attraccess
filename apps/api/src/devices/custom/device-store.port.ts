/** What every stored HTTP or MQTT device has, whatever its definition looks like. */
export interface StoredDevice<Definition> {
  /** A UUID, so a flow file of another installation never points at the wrong device. */
  id: string;
  name: string;
  definition: Definition;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeviceInput<Definition> {
  name: string;
  /** Its secret values, if it has any, are encrypted. */
  definition: Definition;
}

/** The devices of one kind: HTTP devices and MQTT devices each have a store of their own. */
export interface DeviceStore<Definition> {
  /** Every device, by name. */
  list(): Promise<StoredDevice<Definition>[]>;
  /** Null also for an ID that is no UUID: a flow may name anything. */
  find(id: string): Promise<StoredDevice<Definition> | null>;
  create(id: string, input: DeviceInput<Definition>): Promise<StoredDevice<Definition>>;
  /** Null when the device is gone. */
  update(id: string, input: DeviceInput<Definition>): Promise<StoredDevice<Definition> | null>;
  /** Whether there was one to delete. */
  delete(id: string): Promise<boolean>;
}
