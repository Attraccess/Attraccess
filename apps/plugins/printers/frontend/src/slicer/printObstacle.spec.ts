import { describe, expect, it } from 'vitest';
import type { MachineView } from '../api';
import { machineView } from '../test-utils';
import { printObstacle } from './printObstacle';

const idle: MachineView = { ...machineView, state: 'idle' };
const rights = (patch: Partial<MachineView['rights']>) => ({ ...idle, rights: { ...idle.rights, ...patch } });
const filament = (patch: Partial<MachineView['filament']>) => ({ ...idle, filament: { ...idle.filament, ...patch } });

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
    ['filament', filament({ operation: { step: 'loading', slot: 1 } })],
    ['filamentHelp', filament({ problem: { code: 'waiting', text: null, answers: ['retry', 'abort'] } })],
    // Nothing waits for an answer: the print may start.
    [null, filament({ problem: { code: 'failed', text: null, answers: [] } })],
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
