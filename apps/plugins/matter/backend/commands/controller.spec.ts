import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { MatterCommandsController } from './controller';
import { EndpointReadError } from './read.service';
import { CommandRefusedError } from './refusal';
import type { CommandRefusalReason } from '../../shared/profiles';

const COMMAND = '00000000-0000-4000-8000-000000000001';
const request = { user: { id: 7, authenticationMethod: 'session' } } as unknown as AuthenticatedRequest;
const body = { commandId: COMMAND, profileKey: 'onOff', command: 'on' };

function setup(execute: () => Promise<unknown> = async () => ({ commandId: COMMAND })) {
  const commands = { execute: jest.fn(execute), get: jest.fn(() => null) };
  const reads = { read: jest.fn(async () => ({ nodeId: '5', endpointId: 1 })) };
  return { commands, reads, controller: new MatterCommandsController(commands as never, reads as never) };
}

describe('MatterCommandsController', () => {
  it('passes the typed command to the service with the principal and correlation ID', async () => {
    const { controller, commands } = setup();
    await controller.execute('5', '1', { ...body, confirm: true }, request, 'corr');
    expect(commands.execute).toHaveBeenCalledWith({
      commandId: COMMAND,
      nodeId: '5',
      endpointId: 1,
      profileKey: 'onOff',
      profileCommandId: 'on',
      args: undefined,
      confirmed: true,
      actor: { userId: 7, authenticationMethod: 'session' },
      origin: 'direct',
      correlationId: 'corr',
    });
  });

  it.each([
    ['raw cluster and command IDs', { commandId: COMMAND, clusterId: 6, commandId_: 1 }],
    ['a raw cluster ID next to a command', { ...body, clusterId: 6 }],
    ['a raw payload', { ...body, payload: {} }],
    ['no command ID', { profileKey: 'onOff', command: 'on' }],
    ['a command ID that is no UUID', { ...body, commandId: '1' }],
  ])('never accepts %s', async (_case, given) => {
    const { controller, commands } = setup();
    const failure = await controller.execute('5', '1', given, request).catch((error) => error);
    expect(failure.getStatus()).toBe(400);
    expect(failure.getResponse()).toMatchObject({ result: 'refused', reason: 'invalid_arguments' });
    expect(commands.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['nope', '1', 'unknown_device'],
    ['5', 'nope', 'unknown_endpoint'],
  ])('answers node %s, endpoint %s as %s', async (node, endpoint, reason) => {
    const { controller, commands, reads } = setup();
    for (const failure of [
      await controller.execute(node, endpoint, body, request).catch((error) => error),
      await controller.read(node, endpoint).catch((error) => error),
    ]) {
      expect(failure.getStatus()).toBe(404);
      expect(failure.getResponse()).toMatchObject({ result: 'refused', reason });
    }
    expect(commands.execute).not.toHaveBeenCalled();
    expect(reads.read).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown_command', 404],
    ['invalid_arguments', 400],
    ['unsupported_feature', 422],
    ['sidecar_unavailable', 503],
    ['confirmation_required', 409],
    ['command_id_conflict', 409],
    ['device_faulted', 409],
  ] as [CommandRefusalReason, number][])('answers the refusal %s with %i', async (reason, status) => {
    const { controller } = setup(async () => {
      throw new CommandRefusedError(reason, 'why');
    });
    const failure = await controller.execute('5', '1', body, request).catch((error) => error);
    expect(failure.getStatus()).toBe(status);
    expect(failure.getResponse()).toEqual({ result: 'refused', reason, code: reason, message: 'why' });
  });

  it('lets other failures pass', async () => {
    const { controller } = setup(async () => {
      throw new Error('database');
    });
    await expect(controller.execute('5', '1', body, request)).rejects.toThrow('database');
  });

  it('answers 404 for an unknown command and maps read failures', async () => {
    const { controller, reads } = setup();
    expect(() => controller.get(COMMAND)).toThrow(expect.objectContaining({ status: 404 }));
    await expect(controller.read('5', '1')).resolves.toEqual({ nodeId: '5', endpointId: 1 });
    reads.read.mockRejectedValueOnce(new EndpointReadError('timeout', 'late'));
    await expect(controller.read('5', '1')).rejects.toMatchObject({ status: 504 });
  });
});
