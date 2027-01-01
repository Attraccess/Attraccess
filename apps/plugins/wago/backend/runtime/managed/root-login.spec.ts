import { ControllerCommandError, runScript } from '../../ssh/session';
import { WagoSshError } from '../../ssh/ssh-errors';
import { rootLoginAccepted, rootLoginOpen } from './root-login';

jest.mock('../../ssh/session', () => ({
  ...jest.requireActual<typeof import('../../ssh/session')>('../../ssh/session'),
  runScript: jest.fn(),
}));

describe('asking a controller about root login', () => {
  it.each([
    ['an answered login', async () => '0\n', true, true],
    ['a refused password', async () => Promise.reject(new WagoSshError('authentication')), false, false],
    ['a login whose command hung', async () => Promise.reject(new ControllerCommandError(null, '', true)), false, true],
  ])('%s', async (_case, answer, accepted, open) => {
    jest.mocked(runScript).mockImplementation(answer);
    await expect(rootLoginAccepted('10.0.0.5', 'SHA256:fixture', 'password')).resolves.toBe(accepted);
    await expect(rootLoginOpen('10.0.0.5', 'SHA256:fixture', 'password')).resolves.toBe(open);
  });
});
