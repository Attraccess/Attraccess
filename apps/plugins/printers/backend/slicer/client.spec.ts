import { slicerTlsIdentity } from '@attraccess/slicer-contract';
import { createServer, type Server } from 'node:https';
import { failureText } from '../control/failure';
import { SlicingRig } from '../testing/slicing-rig.test-utils';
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
    await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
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
    await expect(send({ url: other, token })).rejects.toMatchObject({ problem: 'certificate' });
    await expect(send({ url: 'https://127.0.0.1:1', token })).rejects.toMatchObject({
      problem: 'unreachable',
      neverReached: true,
    });
  });
});

describe('what the sidecar answers', () => {
  let slicing: SlicingRig;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
  });
  afterEach(() => slicing.stop());

  it.each([
    ['1.0', null],
    ['1.7', null],
    ['2.0', 'incompatible'],
    ['', 'incompatible'],
  ])('reads version %j of the contract: %s', async (contract, problem) => {
    slicing.slicer.contract = contract;
    const version = slicing.rig.slicerClient.version();
    if (problem) await expect(version).rejects.toMatchObject({ problem });
    else await expect(version).resolves.toMatchObject({ contract });
  });

  it.each([
    [{ code: 'slicer_failed', returnCode: -14 }, 'slicer_memory'],
    [{ code: 'slicer_failed', returnCode: -63 }, 'objects_overlap'],
    [{ code: 'slicer_failed', returnCode: -1 }, 'slicer_failed'],
    [{ code: 'timeout' }, 'slice_timeout'],
    [{ code: 'too_complex' }, 'model_too_complex'],
    [{ code: 'unknown_profile' }, 'profile_unknown'],
    [{ code: 'unauthorized' }, 'slicer_unavailable'],
  ] as const)('tells %j in words and keeps the reason of the slicer for the log', async (fail, code) => {
    const warn = jest.spyOn(slicing.rig.context.logger, 'warn' as never);
    slicing.slicer.fail = { ...fail, message: 'objects are too close' };
    const project = await slicing.createProject();
    await expect(slicing.slice(project.id)).resolves.toMatchObject({ state: 'failed', error: failureText(code) });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('objects are too close'));
  });

  it.each(['字', '😀'])('takes many long warnings in another script (%s)', async (sign) => {
    slicing.slicer.warnings = Array.from({ length: 10 }, (_, index) => `${index}${sign.repeat(199)}`);
    const project = await slicing.createProject();
    await expect(slicing.slice(project.id)).resolves.toMatchObject({ state: 'done' });
  });

  it('keeps the names of models out of the log', async () => {
    const warn = jest.spyOn(slicing.rig.context.logger, 'warn' as never);
    slicing.slicer.fail = { code: 'slicer_failed', returnCode: -100, message: 'object Gift for Kim has no layers' };
    const { id } = await slicing.createProject();
    await expect(slicing.slice(id)).resolves.toMatchObject({ error: failureText('model_unsliceable') });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Slice \d+ failed: slicer_failed -100$/));
  });
});
