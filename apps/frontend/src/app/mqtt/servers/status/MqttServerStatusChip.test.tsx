import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MqttServerStatusChip } from './MqttServerStatusChip';
import { STATUS_SEVERITY } from './statusSeverity';

afterEach(cleanup);

const chip = () => document.querySelector('[data-cy="chip"]') as HTMLElement;

describe('MqttServerStatusChip', () => {
  it('shows an unknown state as a grey chip when no status is known', () => {
    render(<MqttServerStatusChip status={undefined} data-cy="chip" />);
    expect(chip()).toHaveAttribute('data-state', 'unknown');
    expect(chip()).toHaveTextContent('Unknown');
  });

  it.each([
    ['connected', 'Connected'],
    ['connecting', 'Connecting…'],
    ['error', 'Error'],
    ['not_in_use', 'Not in use'],
  ] as const)('labels %s', (state, label) => {
    render(<MqttServerStatusChip status={{ state, since: null, lastError: null }} data-cy="chip" />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(chip()).toHaveTextContent(`Connection status: ${label}`);
  });

  it('makes the Not in use chip a focusable tooltip trigger, which explains it', () => {
    render(<MqttServerStatusChip status={{ state: 'not_in_use', since: null, lastError: null }} data-cy="chip" />);
    expect(chip().closest('[tabindex="0"]')).not.toBeNull();
  });

  it('sorts errors first and idle servers last', () => {
    const order = Object.entries(STATUS_SEVERITY)
      .sort((a, b) => a[1] - b[1])
      .map(([state]) => state);
    expect(order).toEqual(['error', 'connecting', 'connected', 'not_in_use']);
  });
});
