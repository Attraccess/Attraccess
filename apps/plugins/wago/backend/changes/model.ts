/** What is stored about an update or a connection change while it runs, and after it failed. */
import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import type { SoftwareFailure } from '../../shared/management';

export type ChangeKind = 'update' | 'connection';

interface Change {
  /** Names the change in the controller's journal. */
  token: string;
  principal: PluginAuditPrincipal | null;
  /** The controller was not reached after the switch began: how it ended is asked again later. */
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
  failure?: { mqttServerName: string; restored: boolean };
}
