// What an HTTP device must fulfil beyond its format.
import type {
  CustomDeviceHeader,
  HttpDeviceAction,
  HttpDeviceDefinition,
  HttpDeviceRequest,
} from '@attraccess/application-models';
import { Check, usesOnlyDeclared, type Place } from './definition-check';
import type { DefinitionIssue } from './definition-issue';
import { originOf } from './http-address';

const FULL_ADDRESS = 'Enter a full address such as http://192.168.1.20/status, or choose a connection.';
const LOGIN_IN_ADDRESS = 'Do not put a login into the address. Enter it in a connection.';

const USER_INFO = /^\s*[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i;

function checkHeaders(check: Check, headers: readonly CustomDeviceHeader[], at: Place): void {
  headers.forEach(({ value, secret }, index) =>
    check.require(secret || value !== null, [...at, 'headers', index, 'value'], 'Enter a value.'),
  );
}

function checkRequest(check: Check, { connectionId, path, headers }: HttpDeviceRequest, at: Place): void {
  checkHeaders(check, headers, at);
  if (connectionId !== null) return;
  if (USER_INFO.test(path)) check.add([...at, 'path'], LOGIN_IN_ADDRESS);
  // An action may take the whole address from an argument.
  else if (!/^\s*\{\{/.test(path)) {
    check.require(/^\s*https?:\/\//i.test(path) && originOf(path) !== null, [...at, 'path'], FULL_ADDRESS);
  }
}

function checkAction(check: Check, { request, arguments: declared }: HttpDeviceAction, at: Place): void {
  const uses = usesOnlyDeclared(check, declared, [...at, 'request']);
  checkRequest(check, request, [...at, 'request']);
  for (const field of ['method', 'path', 'body'] as const) uses(request[field], [field]);
  request.headers.forEach(({ value, secret }, index) => uses(secret ? null : value, ['headers', index, 'value']));
  check.argumentDefaults(declared, at);
}

export function checkHttpDefinition({ connections, states, actions }: HttpDeviceDefinition): DefinitionIssue[] {
  const check = new Check();
  connections.forEach((connection, index) => checkHeaders(check, connection.headers, ['connections', index]));
  states.forEach((state, index) => {
    check.valuePath(state.path, ['states', index, 'path']);
    check.enumOptions(state, ['states', index]);
    checkRequest(check, state.source, ['states', index, 'source']);
  });
  actions.forEach((action, index) => {
    checkAction(check, action, ['actions', index]);
    check.setStates(action, states, ['actions', index]);
  });
  return check.issues;
}
