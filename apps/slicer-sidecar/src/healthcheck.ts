// The container health check (`node healthcheck.js`): the liveness path over loopback, without the token.
import { SLICER_PATHS, slicerCaCertificate } from '@attraccess/slicer-contract';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { idlesWithoutToken, loadConfig } from './config';

function probe(): Promise<boolean> {
  // An idle sidecar is doing what it should.
  if (idlesWithoutToken()) return Promise.resolve(true);
  const config = loadConfig();
  const wildcard = ['0.0.0.0', '::', '[::]'].includes(config.host);
  return new Promise((resolve) => {
    const request = (config.tls ? httpsRequest : httpRequest)(
      {
        host: wildcard ? '127.0.0.1' : config.host.replace(/^\[|\]$/g, ''),
        port: config.port,
        path: SLICER_PATHS.live,
        headers: { host: 'localhost' },
        ...(config.tls ? { ca: slicerCaCertificate(config.token), servername: 'localhost' } : {}),
      },
      (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      },
    );
    request.setTimeout(5_000, () => request.destroy());
    request.on('error', () => resolve(false));
    request.end();
  });
}

probe().then(
  (live) => process.exit(live ? 0 : 1),
  () => process.exit(1),
);
