import type { MqttServerClientId, MqttServerRecord } from '@attraccess/application-models';
import { BadRequestException } from '@nestjs/common';
import type { MqttClientIdSettings } from '../mqtt-client-ids';

type ClientIdRequest = Partial<Omit<MqttClientIdSettings, 'clientId'>> & { clientId?: string | null };

const AUTOMATIC: MqttClientIdSettings = {
  clientIdMode: 'automatic',
  clientId: null,
  clientIdNamePosition: 'after',
  clientIdsByServer: [],
};

/** Another client ID without a mode is what API clients sent before the modes existed: the ID as it is, or none. */
function requestedMode(request: ClientIdRequest, saved: MqttClientIdSettings): MqttServerRecord['clientIdMode'] {
  if (request.clientIdMode) return request.clientIdMode;
  if (request.clientId === undefined || (request.clientId || null) === (saved.clientId || null)) {
    return saved.clientIdMode;
  }
  return request.clientId ? 'shared' : 'automatic';
}

function assertNoDuplicates(entries: MqttServerClientId[]): void {
  for (const field of ['serverName', 'clientId'] as const) {
    if (new Set(entries.map((entry) => entry[field])).size < entries.length) {
      throw new BadRequestException(`clientIdsByServer must not contain the same ${field} twice`);
    }
  }
}

/**
 * The client ID settings to store: the request over the saved ones, without what the mode does not use. Throws 400
 * when the mode needs an ID and there is none, or when two servers would share an ID.
 */
export function clientIdSettings(
  request: ClientIdRequest,
  saved: MqttClientIdSettings = AUTOMATIC,
): MqttClientIdSettings {
  const clientIdMode = requestedMode(request, saved);
  const usesEnteredId = clientIdMode === 'shared' || clientIdMode === 'with_server_name';
  const clientId = (request.clientId === undefined ? saved.clientId : request.clientId) || null;
  if (usesEnteredId && !clientId?.trim()) {
    throw new BadRequestException(`clientId is required when clientIdMode is ${clientIdMode}`);
  }
  const clientIdsByServer =
    clientIdMode === 'per_server'
      ? (request.clientIdsByServer ?? saved.clientIdsByServer).map((entry) => ({
          serverName: entry.serverName.trim(),
          clientId: entry.clientId,
        }))
      : [];
  assertNoDuplicates(clientIdsByServer);
  return {
    clientIdMode,
    clientId: usesEnteredId ? clientId : null,
    clientIdNamePosition: request.clientIdNamePosition ?? saved.clientIdNamePosition,
    clientIdsByServer,
  };
}
