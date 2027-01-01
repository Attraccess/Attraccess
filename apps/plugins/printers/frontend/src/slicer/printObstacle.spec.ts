import { describe, expect, it } from 'vitest';
import type { MachineView } from '../api';
import { machineView } from '../test-utils';
import { printObstacle } from './printObstacle';

const idle: MachineView = { ...machineView, state: 'idle' };
const rights = (patch: Partial<MachineView['rights']>) => ({ ...idle, rights: { ...idle.rights, ...patch } });

describe('what stands in the way of a print', () => {
  it.each<[string | null, MachineView | null | undefined]>([
    [null, idle],
    ['notAllowed', null],
    ['unknown', undefined],
    ['offline', { ...idle, online: false }],
    ['unsupported', { ...idle, controllable: false }],
    ['unsupported', { ...idle, capabilities: ['upload'] }],
    ['busy', { ...idle, state: 'paused' }],
    ['busy', { ...idle, starting: 'sending' }],
    ['unconfirmed', { ...idle, starting: 'unconfirmed' }],
    ['fault', { ...idle, state: 'error' }],
    ['notAllowed', rights({ start: false })],
    // The dialog starts the session that is missing.
    [null, rights({ start: false, hasSession: false })],
    ['notAllowed', rights({ start: false, hasSession: false, mayPrint: false })],
  ])('is %s', (reason, view) => {
    expect(printObstacle(2, view)).toBe(reason);
  });

  it('is the missing resource before anything else', () => {
    expect(printObstacle(null, undefined)).toBe('noResource');
  });
});
