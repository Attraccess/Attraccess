import type {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
} from '@attraccess/react-query-client';

/** The device as it stands in the form, for trying out a part of it. */
export interface TrialBody {
  definition: Record<string, unknown>;
  /** The saved device whose stored secrets are used. */
  deviceId?: string;
}

export interface SaveBody {
  name: string;
  definition: Record<string, unknown>;
}

/** The calls of the API for devices of one kind: HTTP and MQTT devices have routes of their own. */
export interface DeviceKindApi {
  /** Creates the device without an ID, or changes the saved one. */
  save: (deviceId: string | undefined, body: SaveBody) => Promise<{ id: string }>;
  isSaving: boolean;
  /** `connectionId`: which address of an HTTP device; an MQTT device has its one server. */
  testConnection: (trial: TrialBody, connectionId?: string) => Promise<CustomDeviceConnectionTestDto>;
  testState: (trial: TrialBody & { stateKey: string }) => Promise<CustomDeviceStateTestDto>;
  testAction: (trial: TestCustomDeviceActionDto) => Promise<CustomDeviceActionTestDto>;
}
