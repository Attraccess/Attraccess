import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtimeVersion } from '../manifest.json';
import { ReportedMarker } from './reported-marker';

const ready = { connected: true, configurationAccepted: true, hardwareAvailable: true, ready: true };
const unconfigured = { ...ready, configurationAccepted: false, ready: false };

describe('the started-and-reported marker', () => {
  let directory: string;
  let connected: boolean;
  let errors: unknown[];
  let marker: ReportedMarker;

  const create = (statePath = join(directory, 'state.json')) =>
    new ReportedMarker(
      statePath,
      () => connected,
      (error) => errors.push(error),
    );
  const written = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return readFile(join(directory, 'reported'), 'utf8').catch(() => undefined);
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'wago-reported-'));
    connected = true;
    errors = [];
    marker = create();
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it.each([
    ['a ready runtime', ready],
    ['an unconfigured runtime with its hardware', unconfigured],
  ])('writes the runtime version for %s', async (_name, readiness) => {
    marker.startupCompleted();
    marker.heartbeatAcknowledged();
    marker.readiness(readiness);
    expect(await written()).toBe(runtimeVersion);
  });

  it.each([
    ['startup has not completed', false, true, ready],
    ['no heartbeat was acknowledged', true, false, ready],
    ['a configured runtime is not ready', true, true, { ...ready, ready: false }],
    ['an unconfigured runtime misses its hardware', true, true, { ...unconfigured, hardwareAvailable: false }],
  ])('writes nothing while %s', async (_name, started, heartbeat, readiness) => {
    if (started) marker.startupCompleted();
    if (heartbeat) marker.heartbeatAcknowledged();
    marker.readiness(readiness);
    expect(await written()).toBeUndefined();
  });

  it('waits for the connection and writes only once', async () => {
    connected = false;
    marker.startupCompleted();
    marker.heartbeatAcknowledged();
    marker.readiness(ready);
    expect(await written()).toBeUndefined();

    connected = true;
    marker.readiness(ready);
    expect(await written()).toBe(runtimeVersion);
    await rm(join(directory, 'reported'));
    marker.heartbeatAcknowledged();
    expect(await written()).toBeUndefined();
  });

  it('reports a failed write without throwing', async () => {
    await writeFile(join(directory, 'file'), '');
    marker = create(join(directory, 'file', 'state.json'));
    marker.startupCompleted();
    marker.heartbeatAcknowledged();
    marker.readiness(ready);
    await written();
    expect(errors).toHaveLength(1);
  });
});
