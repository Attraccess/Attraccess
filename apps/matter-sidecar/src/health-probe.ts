import { OPERATIONS } from '@attraccess/matter-contract';
import { X509Certificate } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { idlesWithoutToken, isLoopbackHost, LOOPBACK_HOST, loadConfig, type SidecarConfig } from './config';

const LIVE_PATH = OPERATIONS.find((operation) => operation.id === 'health.live')?.path ?? '/health/live';

/**
 * The container health check: `GET /health/live` over loopback, never `/health/ready` (that is 503 until the plugin
 * attaches storage, which is normal for a sidecar no plugin uses yet). An idle sidecar (no token, see
 * `idlesWithoutToken`) counts as healthy: it is doing what it should.
 */
export async function probeLiveness(
  env: Record<string, string | undefined> = process.env,
  timeoutMs = 5_000,
): Promise<boolean> {
  if (idlesWithoutToken(env)) return true;
  const config = loadConfig(env);
  return new Promise<boolean>((resolve) => {
    const req = (config.tls ? httpsRequest : httpRequest)(probeRequest(config), (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve(false));
    req.end();
  });
}

/** Where and how the probe connects. It never sends the service token: `/health/live` needs none. */
export function probeRequest(config: SidecarConfig): RequestOptions {
  // A wildcard bind is reached over loopback; a sidecar bound to one address only answers there.
  const wildcard = ['0.0.0.0', '::', '[::]'].includes(config.host);
  const host = wildcard || isLoopbackHost(config.host) ? LOOPBACK_HOST : config.host.replace(/^\[|\]$/g, '');
  const base = {
    host,
    port: config.port,
    path: LIVE_PATH,
    method: 'GET',
    // A loopback name, so the sidecar's Host check accepts it without MATTER_SIDECAR_ALLOWED_HOSTS.
    headers: { host: 'localhost' },
    agent: false as const,
  };
  if (!config.tls) return base;
  if (config.tls.source === 'derived') {
    // The derived server certificate always covers `localhost`: verified like any client does.
    return { ...base, ca: config.tls.ca, servername: 'localhost' };
  }
  // An operator's own certificate need not name localhost or chain to a CA this process knows, so the probe pins it:
  // the configured leaf is the trust anchor, and the server must present exactly that certificate.
  const pinned = new X509Certificate(config.tls.cert).fingerprint256;
  return {
    ...base,
    ca: config.tls.cert,
    allowPartialTrustChain: true,
    servername: 'localhost',
    checkServerIdentity: (_host, certificate) =>
      certificate.fingerprint256 === pinned
        ? undefined
        : new Error('The sidecar presented a certificate other than MATTER_SIDECAR_TLS_CERT_FILE.'),
  };
}
