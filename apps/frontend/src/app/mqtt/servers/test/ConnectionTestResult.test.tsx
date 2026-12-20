import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { MqttConnectionTestResult } from '@attraccess/react-query-client';
import type { ConnectionTestState } from '../form/useConnectionTest';
import { ConnectionTestResult } from './ConnectionTestResult';

afterEach(cleanup);

const passing: MqttConnectionTestResult = {
  ok: true,
  failedStep: 'login',
  steps: [
    { step: 'dns', status: 'ok', durationMs: 4, message: 'Resolved to 10.0.0.2' },
    { step: 'tcp', status: 'ok', durationMs: 6, message: 'Connected to 10.0.0.2:1883' },
    { step: 'tls', status: 'skipped', durationMs: null, message: null },
    { step: 'login', status: 'ok', durationMs: 20, message: 'Broker accepted the login' },
  ],
};

const failing: MqttConnectionTestResult = {
  ok: false,
  failedStep: 'tcp',
  steps: [
    { step: 'dns', status: 'ok', durationMs: 4, message: 'Resolved to 10.0.0.2' },
    { step: 'tcp', status: 'failed', durationMs: 5000, message: 'connect ECONNREFUSED 10.0.0.2:1883' },
    { step: 'tls', status: 'not_run', durationMs: null, message: null },
    { step: 'login', status: 'not_run', durationMs: null, message: null },
  ],
};

const state = (overrides: Partial<ConnectionTestState>): ConnectionTestState => ({
  result: null,
  requestError: null,
  isRunning: false,
  isOutdated: false,
  run: async () => null,
  ...overrides,
});

describe('ConnectionTestResult', () => {
  it('renders nothing before a test ran', () => {
    const { container } = render(<ConnectionTestResult test={state({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a running test', () => {
    render(<ConnectionTestResult test={state({ isRunning: true })} />);
    expect(screen.getByText('Testing the connection…')).toBeInTheDocument();
  });

  it('lists every step of a passing test, marking the skipped TLS step', () => {
    render(<ConnectionTestResult test={state({ result: passing })} />);
    expect(screen.getByText('Connection works')).toBeInTheDocument();
    const steps = within(document.querySelector('[data-cy="mqtt-connection-test-result-steps"]') as HTMLElement);
    expect(steps.getAllByRole('listitem')).toHaveLength(4);
    expect(document.querySelector('[data-step="tls"]')).toHaveAttribute('data-status', 'skipped');
    expect(steps.getByText('Resolved to 10.0.0.2')).toBeInTheDocument();
  });

  it('names the failed step and its error, and shows the later steps as not run', () => {
    render(<ConnectionTestResult test={state({ result: failing })} />);
    expect(screen.getByText('Failed at TCP connection: connect ECONNREFUSED 10.0.0.2:1883')).toBeInTheDocument();
    expect(document.querySelector('[data-step="tcp"]')).toHaveAttribute('data-status', 'failed');
    expect(document.querySelector('[data-step="login"]')).toHaveAttribute('data-status', 'not_run');
  });

  it('says when the settings changed after the test', () => {
    render(<ConnectionTestResult test={state({ result: passing, isOutdated: true })} />);
    expect(screen.getByText(/settings changed after this test/)).toBeInTheDocument();
  });

  it('notes that the form values were tested, not the saved ones', () => {
    render(<ConnectionTestResult test={state({ result: passing })} isUnsavedForm />);
    expect(screen.getByText(/not the saved ones/)).toBeInTheDocument();
  });

  it('shows a request that could not run', () => {
    render(<ConnectionTestResult test={state({ requestError: 'Forbidden' })} />);
    expect(screen.getByText('The test could not be run: Forbidden')).toBeInTheDocument();
  });
});
