import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MqttConnectionTestResult } from '@attraccess/react-query-client';
import { ConnectionTestResult, type ConnectionTestResultProps } from './ConnectionTestResult';

afterEach(cleanup);

// A passing test has no failed step: the API sends null, which the generated type does not admit yet.
const passing = {
  ok: true,
  failedStep: null,
  steps: [
    { step: 'dns', status: 'ok', durationMs: 4, message: 'Resolved to 10.0.0.2' },
    { step: 'tcp', status: 'ok', durationMs: 6, message: 'Connected to 10.0.0.2:1883' },
    { step: 'tls', status: 'skipped', durationMs: null, message: null },
    { step: 'login', status: 'ok', durationMs: 20, message: 'Broker accepted the login' },
  ],
} as unknown as MqttConnectionTestResult;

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

function renderResult(overrides: Partial<ConnectionTestResultProps>) {
  return render(
    <ConnectionTestResult result={null} requestError={null} isRunning={false} isOutdated={false} {...overrides} />,
  );
}

const region = () => document.querySelector('[aria-live="polite"]') as HTMLElement;

describe('ConnectionTestResult', () => {
  it('keeps an empty live region before a test ran', () => {
    renderResult({});
    expect(region()).toBeInTheDocument();
    expect(region()).toBeEmptyDOMElement();
  });

  it('shows a running test inside the live region', () => {
    renderResult({ isRunning: true });
    expect(within(region()).getByText('Testing the connection…')).toBeInTheDocument();
  });

  it('lists every step of a passing test, marking the skipped TLS step', () => {
    const consoleError = vi.spyOn(console, 'error');
    renderResult({ result: passing });
    expect(screen.getByText('Connection works')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="mqtt-connection-test-result-summary"]')).toHaveTextContent(
      'Every step passed in 30 ms.',
    );
    const steps = within(document.querySelector('[data-cy="mqtt-connection-test-result-steps"]') as HTMLElement);
    expect(steps.getAllByRole('listitem')).toHaveLength(4);
    expect(document.querySelector('[data-step="tls"]')).toHaveAttribute('data-status', 'skipped');
    expect(steps.getByText('Resolved to 10.0.0.2')).toBeInTheDocument();
    // No text is looked up for a failed step there is none of.
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('names the failed step and its error, and shows the later steps as not run', () => {
    renderResult({ result: failing });
    expect(screen.getByText('Failed at TCP connection: connect ECONNREFUSED 10.0.0.2:1883')).toBeInTheDocument();
    expect(document.querySelector('[data-step="tcp"]')).toHaveAttribute('data-status', 'failed');
    expect(document.querySelector('[data-step="login"]')).toHaveAttribute('data-status', 'not_run');
  });

  it('names the failed step without a trailing colon when it has no message', () => {
    renderResult({
      result: {
        ok: false,
        failedStep: 'login',
        steps: [{ step: 'login', status: 'failed', durationMs: 3, message: null }],
      },
    });
    expect(screen.getByText('Failed at login')).toBeInTheDocument();
    expect(screen.queryByText(/Failed at login:/)).toBeNull();
  });

  it('says when the settings changed after the test', () => {
    renderResult({ result: passing, isOutdated: true });
    expect(screen.getByText(/settings changed after this test/)).toBeInTheDocument();
  });

  it('notes that the form values were tested, not the saved ones', () => {
    renderResult({ result: passing, isUnsavedForm: true });
    expect(screen.getByText(/not the saved ones/)).toBeInTheDocument();
  });

  it('shows a request that could not run under a fixed title, with the reason in the body', () => {
    renderResult({ requestError: 'Forbidden' });
    expect(screen.getByText('The test could not be run')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="mqtt-connection-test-result"]')).toHaveTextContent('Forbidden');
  });
});
