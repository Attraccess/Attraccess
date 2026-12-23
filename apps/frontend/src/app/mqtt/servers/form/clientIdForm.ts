import { MqttClientIdMode, MqttClientIdNamePosition, type MqttServerClientId } from '@attraccess/react-query-client';
import type { MqttServerFormValues } from './serverForm';

type ClientIdBody = Pick<
  MqttServerFormValues,
  'clientId' | 'clientIdMode' | 'clientIdNamePosition' | 'clientIdsByServer'
>;

export type ClientIdProblem = 'required' | 'duplicate';

/** What is wrong with one row of the list of client IDs; undefined fields are fine. */
export type ClientIdEntryProblems = Partial<Record<keyof MqttServerClientId, ClientIdProblem>>;

/** The modes that use the entered client ID. */
export function usesEnteredClientId(mode: MqttClientIdMode | undefined): boolean {
  return mode === MqttClientIdMode.SHARED || mode === MqttClientIdMode.WITH_SERVER_NAME;
}

/** The client ID settings of a request, without what the chosen mode does not use (a half-filled row, for example). */
export function clientIdBody(values: MqttServerFormValues): ClientIdBody {
  const mode = values.clientIdMode;
  const entries = mode === MqttClientIdMode.PER_SERVER ? (values.clientIdsByServer ?? []) : [];
  return {
    clientIdMode: mode,
    clientId: usesEnteredClientId(mode) ? values.clientId : '',
    clientIdNamePosition: values.clientIdNamePosition,
    clientIdsByServer: entries.map((entry) => ({ ...entry, serverName: entry.serverName.trim() })),
  };
}

/** The client ID a server gets in the mode "ID plus server name", as the API builds it. */
export function clientIdWithServerName(
  clientId: string,
  serverName: string,
  position: MqttClientIdNamePosition | undefined,
): string {
  return position === MqttClientIdNamePosition.BEFORE ? `${serverName}-${clientId}` : `${clientId}-${serverName}`;
}

/** Checks each row: both fields filled, and no name and no client ID a row above already has. */
export function clientIdEntryProblems(entries: MqttServerClientId[]): ClientIdEntryProblems[] {
  const problemOf = (index: number, field: keyof MqttServerClientId): ClientIdProblem | undefined => {
    const value = entries[index][field].trim();
    if (value === '') return 'required';
    return entries.slice(0, index).some((entry) => entry[field].trim() === value) ? 'duplicate' : undefined;
  };
  return entries.map((_, index) => ({
    serverName: problemOf(index, 'serverName'),
    clientId: problemOf(index, 'clientId'),
  }));
}

/** Whether the chosen mode has what it needs. */
export function isClientIdFormValid(values: MqttServerFormValues): boolean {
  if (usesEnteredClientId(values.clientIdMode)) return !!values.clientId?.trim();
  if (values.clientIdMode !== MqttClientIdMode.PER_SERVER) return true;
  return clientIdEntryProblems(values.clientIdsByServer ?? []).every(
    ({ serverName, clientId }) => !serverName && !clientId,
  );
}
