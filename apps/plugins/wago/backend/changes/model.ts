/** What is stored about an update or a connection change while it runs, and after it failed. */
import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import type { ControllerConnectionStatus, SoftwareFailure } from '../../shared/management';

interface Change {
  /** Names the change in the controller's journal. */
  token: string;
  principal: PluginAuditPrincipal | null;
  /** How it ended is not known for good: the controller is asked again later. */
  unconfirmed?: boolean;
}

export interface UpdateChange extends Change {
  from: string | null;
  to: string;
  failure?: SoftwareFailure;
}

export interface ConnectionChangeRecord extends Change {
  mqttServerId: number;
  previousMqttServerId: number;
  /** The MQTT password was renewed on the same server, so the old runtime needs the new one too. */
  renewed: boolean;
  failure?: NonNullable<ControllerConnectionStatus['failure']>;
}

export type ControllerChange =
  { kind: 'update'; value: UpdateChange } | { kind: 'connection'; value: ConnectionChangeRecord };

export type ChangeKind = ControllerChange['kind'];

export type StoredChange = ControllerChange & {
  controllerId: number;
  state: 'running' | 'failed';
  /** When it was last written, in milliseconds. */
  at: number;
};

/** Its outcome still has to be asked for. */
export const isOpen = ({ state, value }: StoredChange) => state === 'running' || !!value.unconfirmed;
