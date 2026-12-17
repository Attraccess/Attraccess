import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimpleFlowDevice } from '@attraccess/application-models';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import { SimpleFlowDeviceCard } from './SimpleFlowDeviceCard';

const state = vi.hoisted(() => ({
  schema: null as unknown,
  isLoading: false,
  seen: [] as SimpleFlowDevice[],
}));
vi.mock('./useControlSchema', () => ({
  useControlSchema: () => ({ schema: state.schema, isLoading: state.isLoading, hasFailed: false }),
}));

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;
const schemaWith = (actions: string[], args: Record<string, unknown> = {}) => ({
  properties: {
    parts: { type: 'array', default: ['main'], items: { oneOf: [{ const: 'main', title: 'Main' }] } },
    action: { type: 'string', oneOf: actions.map((action) => ({ const: action, title: action })) },
    ...args,
  },
  required: [],
});

function Harness({ initial }: { initial: SimpleFlowDevice }) {
  const [device, setDevice] = useState(initial);
  return (
    <SimpleFlowDeviceCard
      owner={OWNER}
      device={device}
      onChange={(next) => {
        state.seen.push(next);
        setDevice(next);
      }}
      onRemove={vi.fn()}
      onValidityChange={vi.fn()}
    />
  );
}
const show = (initial: SimpleFlowDevice) =>
  render(<TestWrapper initialRoute="/" routes={<Route path="/" element={<Harness initial={initial} />} />} />);
const picked = { provider: 'custom', deviceId: 'plug', part: '', start: null, end: null };

beforeEach(() => {
  state.schema = null;
  state.isLoading = false;
  state.seen = [];
});

describe('SimpleFlowDeviceCard', () => {
  it('renders an empty device while the device choices are still loading', () => {
    state.isLoading = true;
    show({ provider: '', deviceId: '', part: '', start: null, end: null });
    expect(screen.getByRole('button', { name: /remove/i })).toBeInTheDocument();
    expect(state.seen).toEqual([]);
  });

  it('gives a picked device its only part, then on at the start and off at the end', async () => {
    state.schema = schemaWith(['on', 'off', 'toggle']);
    show(picked);
    await waitFor(() =>
      expect(state.seen.at(-1)).toEqual({
        ...picked,
        part: 'main',
        start: { action: 'on', args: {} },
        end: { action: 'off', args: {} },
      }),
    );
    expect(state.seen[0]).toEqual({ ...picked, part: 'main' });
    // One part: no part to choose.
    expect(screen.queryByText('Part of the device')).toBeNull();
  });

  it('preselects nothing for a device without on, off or set', async () => {
    state.schema = schemaWith(['pulse']);
    show(picked);
    await waitFor(() => expect(state.seen.at(-1)).toEqual({ ...picked, part: 'main', start: null, end: null }));
    expect(screen.getByText('Choose an action for the start, the end or both.')).toBeInTheDocument();
  });

  it('preselects "set" only when it is a plain on/off switch', async () => {
    state.schema = schemaWith(['set'], { arg_level: { type: 'number', title: 'Level', default: 3 } });
    show(picked);
    await waitFor(() => expect(state.seen.at(-1)).toMatchObject({ part: 'main', start: null, end: null }));
    expect(state.seen.some((device) => device.start?.action === 'set')).toBe(true);
  });

  it('keeps a saved action as it is', async () => {
    state.schema = schemaWith(['on', 'off']);
    const saved = { ...picked, part: 'main', start: { action: 'off', args: {} }, end: null };
    show(saved);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.seen).toEqual([]);
  });
});
