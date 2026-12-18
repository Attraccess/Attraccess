import {
  HttpDeviceDefinitionSchema,
  type CustomDeviceHeader,
  type CustomDeviceLogin,
  type HttpDeviceRequest,
} from '@attraccess/application-models';
import { newUid } from './draft';
import { draftActionOf, draftStateOf } from './draftItems';
import type { DraftHttpRequest, DraftLogin, HttpDeviceDraft } from './httpDraft';
import { newHeader, NO_LOGIN } from './httpItems';

interface HttpDraftOrigin {
  name: string;
  /** The definition as the API or a template gave it. */
  definition: unknown;
  /** Where the server keeps a secret, such as `connections.0.login.password`. */
  storedSecrets?: readonly string[];
  /** Flows may use it already, so its keys stay. */
  isSaved: boolean;
}

/** Fills the form of an HTTP device from a stored device or a template. */
export function httpDraftOf({
  name,
  definition: given,
  storedSecrets = [],
  isSaved,
}: HttpDraftOrigin): HttpDeviceDraft {
  const definition = HttpDeviceDefinitionSchema.parse(given);
  const isStored = (path: string) => storedSecrets.includes(path);
  const headers = (list: readonly CustomDeviceHeader[], at: string) =>
    list.map((header, index) => newHeader(header, isStored(`${at}.headers.${index}.value`)));
  const request = (item: HttpDeviceRequest, at: string): DraftHttpRequest => ({
    ...item,
    connectionId: item.connectionId ?? null,
    headers: headers(item.headers, at),
  });
  const loginOf = (login: CustomDeviceLogin, at: string): DraftLogin => ({
    ...NO_LOGIN,
    ...login,
    isPasswordStored: isStored(`${at}.login.password`),
    isTokenStored: isStored(`${at}.login.token`),
  });

  return {
    name,
    type: definition.type,
    model: definition.model ?? '',
    connections: definition.connections.map((item, index) => {
      const at = `connections.${index}`;
      return { ...item, uid: newUid(), login: loginOf(item.login, at), headers: headers(item.headers, at) };
    }),
    states: definition.states.map((item, index) =>
      draftStateOf(
        item,
        { ...request(item.source, `states.${index}.source`), pollSeconds: item.source.pollSeconds },
        isSaved,
      ),
    ),
    actions: definition.actions.map((item, index) =>
      draftActionOf(item, request(item.request, `actions.${index}.request`), isSaved),
    ),
  };
}
