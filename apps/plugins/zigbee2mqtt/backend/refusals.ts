// What the plugin refuses itself, in both languages of the app: it shows `text` in the user's one, and `message` is for
// logs and other callers. What Zigbee2MQTT says stays as it says it.
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BridgeRequestError } from './bridge/model';

export interface Text {
  en: string;
  de: string;
}

const body = (statusCode: number, error: string, text: Text) => ({ statusCode, error, message: text.en, text });

export const badRequest = (text: Text) => new BadRequestException(body(400, 'Bad Request', text));
export const notFound = (text: Text) => new NotFoundException(body(404, 'Not Found', text));
export const conflict = (text: Text) => new ConflictException(body(409, 'Conflict', text));

/** Until every connection has listed its devices, nobody can say that a device does not exist. */
export const notListedYet = () =>
  new ServiceUnavailableException(
    body(503, 'Service Unavailable', {
      en: 'Zigbee2MQTT has not listed its devices yet.',
      de: 'Zigbee2MQTT hat seine Geräte noch nicht genannt.',
    }),
  );

export const NO_DEVICE: Text = {
  en: 'Zigbee2MQTT does not have this device.',
  de: 'Zigbee2MQTT kennt dieses Gerät nicht.',
};

export const OFFLINE: Text = { en: 'Zigbee2MQTT cannot be reached.', de: 'Zigbee2MQTT ist nicht erreichbar.' };

/** Why a request got no answer of Zigbee2MQTT's own. */
const UNANSWERED: Partial<Record<BridgeRequestError['reason'], Text>> = {
  offline: OFFLINE,
  timeout: { en: 'Zigbee2MQTT did not answer in time.', de: 'Zigbee2MQTT hat nicht rechtzeitig geantwortet.' },
};

const unanswered = (error: unknown): Text | undefined =>
  error instanceof BridgeRequestError ? UNANSWERED[error.reason] : undefined;

/** What Zigbee2MQTT says is shown to the person. */
export function asBadRequest(error: unknown): never {
  const own = unanswered(error);
  if (own) throw badRequest(own);
  throw new BadRequestException(error instanceof Error ? error.message : String(error));
}

/**
 * For what the app's device page asks of the provider: what Zigbee2MQTT refuses is wrong input (400), an installation
 * that does not answer is a 502.
 */
export function asRefusal(error: unknown): never {
  const own = unanswered(error);
  if (own) throw new BadGatewayException(body(502, 'Bad Gateway', own));
  if (error instanceof BridgeRequestError) throw new BadRequestException(error.message);
  throw error;
}
