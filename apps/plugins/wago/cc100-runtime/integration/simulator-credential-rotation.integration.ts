import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { WagoCredentialRotationService } from '../../backend/credentials/service';
import { eventually, hardwareId, prefix, temporary } from './simulator-fixtures.test-utils';
import { SimulatorFixture } from './simulator-harness.test-utils';

describe('credential rotation against the executable simulator', () => {
  let fixture: SimulatorFixture;
  beforeEach(async () => {
    fixture = new SimulatorFixture();
    await fixture.setup();
  });
  afterEach(async () => {
    await fixture.cleanup();
  });

  it('rotates a controller claimed through the real claim, which carries its credential epoch', async () => {
    const enrollment = await fixture.service.createEnrollment(hardwareId, 1);
    const statePath = join(temporary, 'rotation-state.json');
    fixture.launch(statePath, {
      WAGO_HARDWARE_ID: hardwareId,
      WAGO_PAIRING_CODE: '482931',
      WAGO_ENROLLMENT_SECRET: enrollment.claimSecret,
      WAGO_ENROLLMENT_USERNAME: enrollment.username,
      WAGO_ENROLLMENT_PASSWORD: enrollment.password!,
    });
    const controllers = fixture.storage.tables.controllers;
    await eventually(async () => expect(await controllers.count()).toBe(1), 'discovery');
    const [discovered] = await controllers.find();
    await fixture.service.claim(discovered.id, 'Rotating simulator', '482931');
    await eventually(
      async () => expect((await controllers.get(discovered.id))?.capabilities).toContain('credential-rotation-v1'),
      'the claimed runtime offers credential rotation',
    );
    const before = JSON.parse(await readFile(statePath, 'utf8')).credentials;
    expect(before.credentialEpoch).toBe((await controllers.get(discovered.id))?.credentialEpoch);

    const rotation = await new WagoCredentialRotationService(fixture.context).rotate(
      discovered.id,
      prefix,
      { userId: 1, authenticationMethod: 'session' },
      { signal: new AbortController().signal, deadline: Date.now() + 15_000, assertOwned: async () => undefined },
    );

    expect(rotation).toEqual({ state: 'completed', revision: 1 });
    const after = JSON.parse(await readFile(statePath, 'utf8')).credentials;
    // The broker only accepts the new password, so the acknowledgement proves an authenticated reconnect.
    expect(after).toEqual({ ...before, password: `rotated-wago-controller-${hardwareId}` });
  });
});
