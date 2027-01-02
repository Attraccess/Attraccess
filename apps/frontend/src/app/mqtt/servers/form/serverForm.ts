import {
  MqttClientIdMode,
  MqttClientIdNamePosition,
  type CreateMqttServerDto,
  type MqttServer,
} from '@attraccess/react-query-client';
import { clientIdBody } from './clientIdForm';

/** What the cards edit: the fields of the create request (the password is only sent when it was typed). */
export type MqttServerFormValues = CreateMqttServerDto;

/** The server list: where the editor and the wizard go back to. */
export const LIST_PATH = '/devices/mqtt/servers';

export const EMPTY_SERVER_FORM: MqttServerFormValues = {
  name: '',
  host: '',
  port: 1883,
  clientId: '',
  clientIdMode: MqttClientIdMode.AUTOMATIC,
  clientIdNamePosition: MqttClientIdNamePosition.AFTER,
  clientIdsByServer: [],
  username: '',
  password: '',
  useTls: false,
  caCert: '',
  tlsInsecure: false,
  tlsServername: '',
  defaultPublishQos: 0,
  defaultPublishRetain: false,
  defaultSubscribeQos: 0,
};

/** The form values of a stored server. */
export function toFormValues(server: MqttServer): MqttServerFormValues {
  return {
    name: server.name,
    host: server.host,
    port: server.port,
    clientId: server.clientId ?? '',
    clientIdMode: server.clientIdMode,
    clientIdNamePosition: server.clientIdNamePosition,
    clientIdsByServer: server.clientIdsByServer,
    username: server.username ?? '',
    password: '',
    useTls: server.useTls,
    caCert: server.caCert ?? '',
    tlsInsecure: server.tlsInsecure ?? false,
    tlsServername: server.tlsServername ?? '',
    defaultPublishQos: server.defaultPublishQos ?? 0,
    defaultPublishRetain: server.defaultPublishRetain ?? false,
    defaultSubscribeQos: server.defaultSubscribeQos ?? 0,
  };
}

/** A port is a whole number from 1 to 65535, as the API checks it. */
export function isValidPort(port: number | undefined): boolean {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535;
}

/** The required fields of the Connection card are filled: a name, a host and a valid port. */
export function isConnectionFormValid(values: MqttServerFormValues): boolean {
  return values.name.trim() !== '' && values.host.trim() !== '' && isValidPort(values.port);
}

/**
 * The create or update body: name and host without surrounding spaces, as the connection test sends them. The password
 * is only there when one was typed, so an update without it keeps the saved one.
 */
export function toServerBody(values: MqttServerFormValues): CreateMqttServerDto {
  const { password, ...others } = values;
  const body: CreateMqttServerDto = {
    ...others,
    ...clientIdBody(values),
    name: others.name.trim(),
    host: others.host.trim(),
  };
  if (password) body.password = password;
  return body;
}

/** The port as the text field shows it; a cleared field is NaN, which is not a valid port. */
export function portToText(port: number | undefined): string {
  return typeof port === 'number' && !Number.isNaN(port) ? String(port) : '';
}

export function textToPort(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

/** The values a connection test depends on. A test result is outdated once these differ. */
export function connectionFingerprint(values: MqttServerFormValues, clearPassword: boolean): string {
  const { host, port, useTls, caCert, tlsServername, tlsInsecure, username, password } = values;
  return JSON.stringify([
    host,
    port,
    useTls,
    caCert,
    tlsServername,
    tlsInsecure,
    username,
    password,
    clientIdBody(values),
    clearPassword,
  ]);
}
