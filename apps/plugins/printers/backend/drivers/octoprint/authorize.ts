// The Application Keys plugin: OctoPrint hands out an API key once somebody confirms the request in its web page.
// OctoPrint forgets a request that is not polled for five seconds.
import type { PrinterDriver } from '../contract';
import { PrinterError } from '../contract';
import { readJson } from '../shared/http';
import { asText } from '../shared/values';
import { OctoPrintClient } from './client';

const APP_NAME = 'Attraccess';
const TOKEN = /^[A-Za-z0-9_-]{1,200}$/;

/** The page to confirm on, always on the printer's own address. */
function confirmUrl(value: unknown, base: string, token: string): string {
  try {
    const url = new URL(asText(value, 2000) ?? '');
    if (url.host === new URL(base).host && (url.protocol === 'http:' || url.protocol === 'https:')) return url.href;
  } catch {
    // Not a URL: build it.
  }
  return `${base}/plugin/appkeys/auth/${token}`;
}

export const authorize: NonNullable<PrinterDriver['authorize']> = {
  async start(config, context) {
    const client = new OctoPrintClient({ ...config, secrets: {} }, context.timing.requestTimeoutMs);
    try {
      const probe = await client.raw('GET', '/plugin/appkeys/probe');
      await probe.body?.cancel().catch(() => undefined);
      if (probe.status !== 204) return null;
      const user = config.options.username;
      const response = await client.raw('POST', '/plugin/appkeys/request', {
        app: APP_NAME,
        ...(user ? { user } : {}),
      });
      if (response.status !== 201) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const location = response.headers.get('location');
      const body = await readJson<{ app_token?: unknown; auth_dialog?: unknown }>(response).catch(() => null);
      const token = asText(body?.app_token, 200) ?? location?.split('/').pop() ?? '';
      if (!TOKEN.test(token)) return null;
      return { token, confirmUrl: confirmUrl(body?.auth_dialog, client.base, token) };
    } catch (error) {
      context.logger.debug(`OctoPrint authorization failed: ${error instanceof PrinterError ? error.code : 'error'}`);
      return null;
    }
  },

  async poll(config, token, context) {
    if (!TOKEN.test(token)) return { status: 'denied' };
    const client = new OctoPrintClient({ ...config, secrets: {} }, context.timing.requestTimeoutMs);
    try {
      const response = await client.raw('GET', `/plugin/appkeys/request/${token}`);
      if (response.status === 200) {
        const apiKey = asText((await readJson<{ api_key?: unknown }>(response)).api_key, 500);
        return apiKey ? { status: 'granted', apiKey } : { status: 'denied' };
      }
      await response.body?.cancel().catch(() => undefined);
      return { status: response.status === 404 ? 'denied' : 'pending' };
    } catch {
      // A passing network problem: the next poll asks again.
      return { status: 'pending' };
    }
  },
};
