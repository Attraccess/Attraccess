/**
 * Tells a WAGO controller from any other device without logging in: its web page (WBM) names itself. Only plain GET
 * requests are sent. This is the one place to change if real hardware answers differently.
 */
import { request as http } from 'node:http';
import { request as https, type RequestOptions } from 'node:https';

export const WAGO_WEB_PORTS = [443, 80] as const;
const MARKER = /wago|\/wbm\b/i;
const MAX_BYTES = 16 * 1024;

function pageNamesWago(address: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const done = (value: boolean) => {
      if (answered) return;
      answered = true;
      clearTimeout(timer);
      call.destroy();
      resolve(value);
    };
    const send = port === 443 ? https : http;
    // The controller's certificate is self-signed; nothing secret is sent.
    const options: RequestOptions = { host: address, port, path: '/', rejectUnauthorized: false, agent: false };
    const call = send(options, (response) => {
      let text = `${response.headers.server ?? ''} ${response.headers.location ?? ''} `;
      if (MARKER.test(text)) return done(true);
      response.on('data', (chunk: Buffer) => {
        text += chunk.toString('latin1');
        if (MARKER.test(text)) done(true);
        else if (text.length > MAX_BYTES) done(false);
      });
      response.on('end', () => done(MARKER.test(text)));
      response.on('error', () => done(false));
    });
    const timer = setTimeout(() => done(false), timeoutMs);
    call.on('error', () => done(false));
    call.end();
  });
}

export async function isWagoController(address: string, timeoutMs = 5_000): Promise<boolean> {
  for (const port of WAGO_WEB_PORTS) if (await pageNamesWago(address, port, timeoutMs)) return true;
  return false;
}
