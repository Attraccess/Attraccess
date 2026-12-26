import { slicerTlsIdentity } from '@attraccess/slicer-contract';
import { createServer, type Server } from 'node:https';
import { failureText } from '../control/failure';
import { sendToSidecar, SlicerError } from './client';
import { failureOf } from './slice.service';

describe('reaching the sidecar over HTTPS', () => {
  const token = 'the-token-the-sidecar-was-given-0123456789';
  let server: Server;
  let url: string;

  beforeAll(async () => {
    const identity = slicerTlsIdentity(token, []);
    server = createServer({ cert: identity.certificateChain, key: identity.privateKey }, (_request, response) =>
      response.end('ok'),
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    url = `https://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const send = (connection: { url: string; token: string }) =>
    sendToSidecar(connection, '/version', null, AbortSignal.timeout(5000));

  it('says a sidecar that was never reached is not available, and only a broken slice is interrupted', () => {
    expect(failureOf(new SlicerError('unreachable', undefined, true))).toEqual(failureText('slicer_unavailable'));
    expect(failureOf(new SlicerError('unreachable'))).toEqual(failureText('slice_interrupted'));
  });

  it('trusts the certificate derived from the token', async () => {
    const response = await send({ url, token });
    response.resume();
    expect(response.statusCode).toBe(200);
  });

  it('tells a wrong token, a wrong name and nobody there apart', async () => {
    await expect(send({ url, token: `${token}-other` })).rejects.toMatchObject({ problem: 'unauthorized' });
    const other = url.replace('127.0.0.1', '127.0.0.2');
    await expect(send({ url: other, token })).rejects.toMatchObject({
      problem: expect.stringMatching(/certificate|unreachable/),
    });
    await expect(send({ url: 'https://127.0.0.1:1', token })).rejects.toMatchObject({
      problem: 'unreachable',
      neverReached: true,
    });
  });
});
