// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { choicesFor, FeaturePicker, featuresToIds, idsToFeatures, pickFeatures } from './dev-serve-picker.mts';

const state = vi.hoisted(() => ({
  render: vi.fn(),
  inputs: new Set<(input: string, key: Record<string, boolean>) => void>(),
}));
vi.mock('ink', async () => {
  const { createElement, useEffect } = await import('react');
  return {
    Box: ({ children }: { children: import('react').ReactNode }) => createElement('div', null, children),
    Text: ({ children }: { children: import('react').ReactNode }) => createElement('span', null, children),
    render: state.render,
    useInput: (handler: (input: string, key: Record<string, boolean>) => void) =>
      useEffect(() => {
        state.inputs.add(handler);
        return () => {
          state.inputs.delete(handler);
        };
      }, [handler]),
  };
});

const NONE = { kiosk: false, attractap: false, matter: false, slicer: false, wagoRuntime: false, plugins: [] };
let confirm: ReturnType<typeof vi.fn>;
let cancel: ReturnType<typeof vi.fn>;
beforeEach(() => {
  confirm = vi.fn();
  cancel = vi.fn();
});
afterEach(() => {
  cleanup();
  state.inputs.clear();
  vi.clearAllMocks();
});
async function key(input = '', key: Record<string, boolean> = {}) {
  await act(async () => {
    for (const handler of [...state.inputs]) handler(input, key);
  });
}
function show(initial: string[]) {
  render(
    createElement(FeaturePicker, { choices: choicesFor(['wago']), initial, onConfirm: confirm, onCancel: cancel }),
  );
}

describe('dev-serve feature picker', () => {
  it('converts between features and choice ids', () => {
    const features = {
      ...NONE,
      kiosk: true,
      attractap: true,
      matter: true,
      wagoRuntime: true,
      plugins: ['wago', 'shelly'],
    };
    expect(featuresToIds(features)).toEqual([
      'kiosk',
      'attractap',
      'matter',
      'wago-runtime',
      'plugin:wago',
      'plugin:shelly',
    ]);
    expect(idsToFeatures(featuresToIds(features))).toEqual({ ...features, plugins: ['shelly', 'wago'] });
    expect(featuresToIds(NONE)).toEqual([]);
  });

  it('lists the assets, the Matter sidecar and every plugin with the initial choices ticked', () => {
    show(['matter']);
    expect(screen.getByText('> [ ] Companion (kiosk) installers')).toBeTruthy();
    expect(screen.getByText('[x] Matter sidecar (also installs the Matter plugin)')).toBeTruthy();
    expect(screen.getByText('[ ] Plugin: wago')).toBeTruthy();
  });

  it('toggles choices with wrapping navigation and confirms them', async () => {
    show(['kiosk']);
    await key(' '); // untick kiosk
    await key('', { upArrow: true }); // wraps to the last choice
    await key(' ');
    await key('', { downArrow: true }); // wraps to the first choice
    await key('', { downArrow: true });
    await key(' ');
    await key('', { return: true });
    expect(confirm).toHaveBeenCalledWith(['plugin:wago', 'attractap']);
  });

  it('toggles all choices and cancels with q or Escape', async () => {
    show([]);
    await key('a');
    await key('', { return: true });
    expect(confirm).toHaveBeenLastCalledWith(['kiosk', 'attractap', 'matter', 'slicer', 'wago-runtime', 'plugin:wago']);
    await key('a');
    await key('', { return: true });
    expect(confirm).toHaveBeenLastCalledWith([]);
    await key('q');
    await key('', { escape: true });
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('resolves the confirmed features or undefined on cancel, after the picker exits', async () => {
    const instance = { unmount: vi.fn(), waitUntilExit: vi.fn(async () => undefined) };
    state.render.mockReturnValue(instance);
    const picked = pickFeatures(['wago'], { ...NONE, plugins: ['wago'] });
    const element = state.render.mock.calls[0][0];
    expect(element.props.initial).toEqual(['plugin:wago']);
    element.props.onConfirm(['matter']);
    expect(await picked).toEqual({ ...NONE, matter: true, slicer: false });
    expect(instance.unmount).toHaveBeenCalled();

    const cancelled = pickFeatures([], NONE);
    state.render.mock.calls[1][0].props.onCancel();
    expect(await cancelled).toBeUndefined();
  });
});
