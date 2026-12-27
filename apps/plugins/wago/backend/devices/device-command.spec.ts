import type { DeviceActionRequest } from '@attraccess/plugins-backend-sdk';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { WagoCommandError } from '../commands/handler';
import type { WagoService } from '../controllers/service';
import { executeDeviceCommand } from './device-command';
import { createWagoRig, type WagoRig } from './testing/wago-rig.test-fixture';

const RUN = '00000000-0000-4000-8000-000000000001';
const request = (changes: Partial<DeviceActionRequest> = {}): DeviceActionRequest => ({
  deviceId: '1',
  part: 'door',
  action: 'set',
  arguments: { value: true },
  origin: 'flow',
  executionId: RUN,
  correlationId: null,
  flow: null,
  ...changes,
});

describe('a command from a flow', () => {
  it.each([
    { error: new WagoCommandError('no', 'refused'), outcome: 'refused' },
    { error: new WagoCommandError('no', 'transport-dispatch'), outcome: 'unreachable' },
    { error: new WagoCommandError('no', 'controller-rejection'), outcome: 'rejected' },
    { error: new WagoCommandError('no', 'acknowledgement-timeout'), outcome: 'unconfirmed' },
    { error: new WagoCommandError('no', 'cancelled'), outcome: 'unconfirmed' },
    { error: new ConflictException('no'), outcome: 'refused' },
    { error: new NotFoundException('no'), outcome: 'refused' },
  ])('ends as $outcome', async ({ error, outcome }) => {
    const executeCommand = jest.fn().mockRejectedValue(error);
    const wago = { executeCommand, runtimeGate: () => null } as unknown as WagoService;
    await expect(executeDeviceCommand(wago, request())).resolves.toEqual({ outcome, reason: 'no' });
  });

  it('passes an unexpected failure on, and refuses a device ID no controller could have', async () => {
    const executeCommand = jest.fn().mockRejectedValue(new Error('storage is gone'));
    const wago = { executeCommand, runtimeGate: () => null } as unknown as WagoService;
    await expect(executeDeviceCommand(wago, request())).rejects.toThrow('storage is gone');
    executeCommand.mockClear();
    for (const deviceId of ['0', '-1', '1.5', 'x', '99999999999999999999'])
      await expect(executeDeviceCommand(wago, request({ deviceId }))).resolves.toMatchObject({ outcome: 'refused' });
    expect(executeCommand).not.toHaveBeenCalled();
  });

  describe('sent to a controller', () => {
    let rig: WagoRig;

    beforeEach(async () => {
      rig = await createWagoRig({
        channels: [
          { id: 'door', capabilities: ['output'] },
          { id: 'lock', capabilities: ['output', 'pulse'], pulse: { durationMs: 500 } },
        ],
      });
      await rig.start();
    });

    afterEach(() => rig.stop());

    it('carries the run as its ID, when it expires and the revision it was checked against', async () => {
      const before = Date.now();
      await expect(rig.provider.execute(request())).resolves.toEqual({ outcome: 'confirmed' });
      const [command] = rig.controller.commands;
      expect(command).toMatchObject({
        id: RUN,
        channelId: 'door',
        action: 'set',
        value: true,
        expectedConfigurationRevision: 1,
      });
      const expiresIn = Date.parse(command.expiresAt as string) - before;
      expect(expiresIn).toBeGreaterThanOrEqual(30_000);
      expect(expiresIn).toBeLessThan(35_000);
    });

    it('is done when the controller has done the same run before', async () => {
      rig.controller.answer = { status: 'duplicate' };
      await expect(rig.provider.execute(request({ part: 'lock', action: 'pulse', arguments: {} }))).resolves.toEqual({
        outcome: 'confirmed',
      });
      expect(rig.controller.commands[0]).not.toHaveProperty('value');
    });

    it('says why the controller did not do it', async () => {
      rig.controller.answer = { status: 'rejected', message: 'guard_not_satisfied' };
      await expect(rig.provider.execute(request())).resolves.toEqual({
        outcome: 'rejected',
        reason: 'guard_not_satisfied',
      });
    });

    it('is not sent when the channel cannot do it', async () => {
      await expect(rig.provider.execute(request({ part: 'lock' }))).resolves.toMatchObject({ outcome: 'refused' });
      await expect(rig.provider.execute(request({ arguments: {} }))).resolves.toMatchObject({ outcome: 'refused' });
      expect(rig.controller.commands).toEqual([]);
    });

    it('waits while the runtime of a controller that just restarted is checked', async () => {
      const image = `sha256:${'a'.repeat(64)}`;
      rig.wago.blockRuntime(1);
      const sent = rig.provider.execute(request());
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(rig.controller.commands).toEqual([]);
      await rig.wago.setRuntimePolicy(1, image, image, 'token-of-the-new-boot');
      await expect(sent).resolves.toEqual({ outcome: 'confirmed' });
      expect(rig.controller.commands).toHaveLength(1);
    });

    // `unreachable`, not `refused`: nothing was sent, and what was asked for is still wanted once the controller is back.
    it('does not reach a controller whose runtime stays unconfirmed or is being replaced', async () => {
      rig.wago.setRuntimeSwitchOver(1, true);
      await expect(rig.provider.execute(request())).resolves.toMatchObject({ outcome: 'unreachable' });
      rig.wago.setRuntimeSwitchOver(1, false);
      rig.wago.blockRuntime(1);
      await expect(rig.provider.execute(request())).resolves.toMatchObject({ outcome: 'unreachable' });
      expect(rig.controller.commands).toEqual([]);
    });
  });
});
