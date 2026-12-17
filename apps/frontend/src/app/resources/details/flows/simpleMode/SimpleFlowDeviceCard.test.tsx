import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { Route } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import { SimpleFlowDeviceCard } from './SimpleFlowDeviceCard';

vi.mock('./useControlSchema', () => ({
  useControlSchema: () => ({ schema: null, isLoading: true, hasFailed: false }),
}));

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;

describe('SimpleFlowDeviceCard', () => {
  it('renders an empty device while the device choices are still loading', () => {
    render(
      <TestWrapper
        initialRoute="/"
        routes={
          <Route
            path="/"
            element={
              <SimpleFlowDeviceCard
                owner={OWNER}
                device={{ provider: '', deviceId: '', part: '', start: null, end: null }}
                onChange={vi.fn()}
                onRemove={vi.fn()}
                onValidityChange={vi.fn()}
              />
            }
          />
        }
      />,
    );
    expect(screen.getByRole('button', { name: /remove/i })).toBeInTheDocument();
  });
});
