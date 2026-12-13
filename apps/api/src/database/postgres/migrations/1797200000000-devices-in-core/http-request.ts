// An old "HTTP Request" node as an action of a device: the address and its login become a connection.
import type { CustomDeviceHeader, CustomDeviceLogin } from '@attraccess/application-models';
import { ActionArguments } from './action-arguments';
import type { ActionInput, DeviceBuilder } from './device-builder';
import type { Data } from './flows';
import { cut, shortText } from './names';
import { isSecretHeader, maskAddress } from './problems';
import { invalid, isDispatch, numberSetting, templateSetting, textSetting } from './settings';
import { fixedText, isFixed, splitTemplate, type Parts } from './split-template';

const DISPATCH_TIMEOUT_SECONDS = 30;
const ORIGIN = /^https?:\/\/[^/?#\s{}\\]+(?=[/?#]|$)/i;
const USER_INFO = /^(https?:\/\/)([^/?#]*)@/i;
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const MAX_HEADERS = 50;

type Header = { name: string; value: Parts };
type UserInfo = { username: string; password: string };
interface Address {
  /** Null when the host depends on the flow: then `path` is the full address. */
  baseUrl: string | null;
  path: Parts;
  user: UserInfo | null;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Takes `user:password@` out of the fixed start of an address. */
function withoutUser(start: string): { start: string; user: UserInfo | null } {
  const match = USER_INFO.exec(start);
  if (!match) return { start, user: null };
  const [username, ...password] = match[2].split(':');
  return {
    start: `${match[1]}${start.slice(match[0].length)}`,
    user: match[2] === '' ? null : { username: decoded(username), password: decoded(password.join(':')) },
  };
}

function addressOf(data: Data): Address {
  const url = textSetting(data, 'url').trim();
  const origin = ORIGIN.exec(url)?.[0];
  if (origin) {
    const { start, user } = withoutUser(origin);
    if (/^https?:\/\/$/i.test(start)) throw invalid('url', 'The address has no host');
    return { baseUrl: start, path: splitTemplate(url.slice(origin.length)), user };
  }
  const [first, ...rest] = splitTemplate(url);
  if (!first) throw invalid('url', 'The address is missing');
  if (!('text' in first)) return { baseUrl: null, path: [first, ...rest], user: null };
  if (!/^https?:\/\//i.test(first.text))
    throw invalid('url', 'The address must start with http:// or https://', maskAddress(url));
  if (rest.length === 0) throw invalid('url', 'This is not a valid address', maskAddress(url));
  const { start, user } = withoutUser(first.text);
  return { baseUrl: null, path: [{ text: start }, ...rest], user };
}

function headersOf({ headers }: Data): Header[] {
  if (headers === undefined || headers === null) return [];
  if (typeof headers !== 'object') throw invalid('headers', 'This must be a list of headers');
  // The last one counts when a name is there twice in different spellings.
  const byName = new Map<string, Header>();
  for (const name of Object.keys(headers)) {
    if (!HEADER_NAME.test(name)) throw invalid('headers', 'This is not a valid header name', name);
    byName.set(name.toLowerCase(), { name, value: headerValue(headers as Data, name) });
  }
  if (byName.size > MAX_HEADERS) throw invalid('headers', `At most ${MAX_HEADERS} headers are possible`);
  return [...byName.values()];
}

function headerValue(headers: Data, name: string): Parts {
  const field = `headers.${name}`;
  if (typeof headers[name] !== 'string') throw invalid(field, 'This must be a text');
  return templateSetting({ [field]: headers[name] }, field);
}

const basicHeader = ({ username, password }: UserInfo): string =>
  `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;

/** The login an `Authorization` header stands for, when sending that login gives exactly the same header. */
function loginOf(value: string): CustomDeviceLogin | null {
  const bearer = /^Bearer (\S+)$/.exec(value);
  if (bearer) return { type: 'bearer', token: bearer[1] };
  const encoded = /^Basic (\S+)$/.exec(value)?.[1];
  if (!encoded) return null;
  const [username, ...rest] = Buffer.from(encoded, 'base64').toString('utf8').split(':');
  const user = { username, password: rest.join(':') };
  // An empty password cannot be stored encrypted; the header can.
  return user.password !== '' && basicHeader(user) === value ? { type: 'basic', ...user } : null;
}

/** The fixed login of a request, apart from the headers everybody may see. */
function separateLogin(headers: readonly Header[], user: UserInfo | null) {
  const secret: CustomDeviceHeader[] = [];
  const open: Header[] = [];
  let login: CustomDeviceLogin = { type: 'none' };
  const all = user
    ? // The login in the address was sent instead of the header.
      [
        ...headers.filter(({ name }) => name.toLowerCase() !== 'authorization'),
        { name: 'Authorization', value: [{ text: basicHeader(user) }] },
      ]
    : headers;
  for (const header of all) {
    const value = fixedText(header.value);
    if (!isSecretHeader(header.name) || !isFixed(header.value) || value === '') open.push(header);
    else {
      const known = header.name.toLowerCase() === 'authorization' ? loginOf(value) : null;
      if (known) login = known;
      else secret.push({ name: header.name, value, secret: true });
    }
  }
  return { secret, open, login };
}

/** Whether the fixed part of a header with an expression is more than the kind of login. */
const hasFixedSecret = ({ name, value }: Header): boolean =>
  isSecretHeader(name) && !/^\s*(bearer|basic|token|digest|apikey)?\s*$/i.test(fixedText(value));

function timeoutOf(data: Data): number | null {
  if (data.timeoutSeconds === undefined) return isDispatch(data) ? DISPATCH_TIMEOUT_SECONDS : null;
  return numberSetting(data, 'timeoutSeconds', { min: 0 }) || null;
}

const loginHeader = (login: CustomDeviceLogin): CustomDeviceHeader[] => {
  if (login.type === 'none') return [];
  const value =
    login.type === 'bearer' ? `Bearer ${login.token}` : basicHeader({ ...login, password: login.password ?? '' });
  return [{ name: 'Authorization', value, secret: true }];
};

const actionName = (method: string, data: Data): string => {
  const address = textSetting(data, 'url').trim().replace(USER_INFO, '$1');
  const place = shortText(address.replace(/^https?:\/\//i, ''), 400).replace(/[?#].*$/, '');
  return cut(`${shortText(method, 20)} ${place}`, 120);
};

export interface NewAction {
  key: string | null;
  arguments: ActionArguments;
}

/** Throws an `InvalidSettingError` or a `BrokenTemplateError`. */
export function addHttpAction(device: DeviceBuilder, data: Data): NewAction {
  const { baseUrl, path, user } = addressOf(data);
  const { secret, open, login } = separateLogin(headersOf(data), user);
  const args = new ActionArguments();
  const method = templateSetting(data, 'method');
  // Without a connection there is nothing that keeps a login, so the request does.
  const own = baseUrl === null ? [...loginHeader(login), ...secret] : [];
  const request: Omit<Extract<ActionInput['request'], { kind: 'http' }>, 'connectionId'> = {
    kind: 'http',
    method: args.fill(method.length === 0 ? [{ text: 'GET' }] : method, 'Method'),
    path: args.fill(path, baseUrl === null ? 'Address' : 'Path'),
    headers: [
      ...own,
      ...open.map((header) => ({
        name: header.name,
        value: args.fill(header.value, header.name, isSecretHeader(header.name)),
        secret: hasFixedSecret(header),
      })),
    ],
    body: args.fill(templateSetting(data, 'body'), 'Body'),
  };
  const timeoutSeconds = timeoutOf(data);
  if (args.tooMany) throw invalid(null, 'The node uses too many different expressions');
  const connectionId = baseUrl === null ? null : device.httpConnection({ baseUrl, login, headers: secret });
  if (connectionId === null && baseUrl !== null) return { key: null, arguments: args };
  const key = device.action(actionName(textSetting(data, 'method') || 'GET', data), {
    arguments: args.definitions(),
    request: { ...request, connectionId },
    waitForAnswer: !isDispatch(data),
    timeoutSeconds,
  });
  return { key, arguments: args };
}
