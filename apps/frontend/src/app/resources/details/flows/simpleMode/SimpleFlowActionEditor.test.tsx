import '@testing-library/jest-dom/vitest';
import { render } from '@testing-library/react';
import { Route } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import { SimpleFlowActionEditor } from './SimpleFlowActionEditor';

const schema = vi.hoisted(() => ({
  properties: { arg_value: { type: 'boolean', title: 'Value' } },
  required: ['arg_value'],
}));
vi.mock('./useControlSchema', () => ({ useControlSchema: () => ({ schema, isLoading: false, hasFailed: false }) }));

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;
const DEVICE = { provider: 'wago', deviceId: 'cc100', part: 'relay-1' };

function show(phase: 'start' | 'end', onChange: (action: unknown) => void) {
  render(
    <TestWrapper
      initialRoute="/"
      routes={
        <Route
          path="/"
          element={
            <SimpleFlowActionEditor
              owner={OWNER}
              phase={phase}
              device={DEVICE}
              actions={[{ const: 'set', title: 'Set' }]}
              value={{ action: 'set', args: {} }}
              onChange={onChange}
              onValidityChange={vi.fn()}
            />
          }
        />
      }
    />,
  );
}

describe('SimpleFlowActionEditor', () => {
  it('switches a "set" action on at the start, not on the schema default of false', () => {
    const onChange = vi.fn();
    show('start', onChange);
    expect(onChange).toHaveBeenCalledWith({ action: 'set', args: { value: true } });
  });

  it('switches a "set" action off at the end', () => {
    const onChange = vi.fn();
    show('end', onChange);
    expect(onChange).toHaveBeenCalledWith({ action: 'set', args: { value: false } });
  });
});
