// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { ERROR_CODES } from '@attraccess/matter-contract';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CONNECTION_ERROR_CAUSES } from '../../shared/connection-error';
import type { ConnectionStatus } from './api';
import { MATTER_COPY } from './i18n';
import { StatusCard } from './StatusCard';
import { status } from './test-utils/fixtures';

const MESSAGE = 'The Matter sidecar is not reachable (ECONNREFUSED).';

function show(lastError: Partial<NonNullable<ConnectionStatus['lastError']>>, language: 'en' | 'de' = 'en') {
  useTranslationState.setState({ language });
  const error = { code: 'network', message: MESSAGE, correlationId: null, ...lastError };
  render(<StatusCard status={status({ state: 'degraded', reason: 'unavailable', lastError: error })} canManage />);
  return screen.getByText(/Last error|Letzter Fehler/).closest('[data-slot="alert-content"]') as HTMLElement;
}

afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

describe('the last error of the status card', () => {
  it.each([
    ['en', 'The Matter sidecar is not reachable.', 'Technical detail: ECONNREFUSED', 'Correlation ID: abc'],
    ['de', 'Der Matter-Sidecar ist nicht erreichbar.', 'Technisches Detail: ECONNREFUSED', 'Korrelations-ID: abc'],
  ] as const)('translates a known cause and keeps the code as a detail (%s)', (language, main, detail, id) => {
    const alert = show({ cause: 'unreachable', detail: 'ECONNREFUSED', correlationId: 'abc' }, language);
    expect(alert).toHaveTextContent(main);
    expect(alert).toHaveTextContent(detail);
    expect(alert).toHaveTextContent(id);
    expect(alert).not.toHaveTextContent(MESSAGE);
  });

  it('has no technical line for a cause without a technical part', () => {
    const alert = show({ cause: 'stream_silent', detail: null });
    expect(alert).toHaveTextContent('The event stream to the Matter sidecar stopped answering pings.');
    expect(alert).not.toHaveTextContent('Technical detail');
  });

  it('translates an error the sidecar sent by its code and shows its own message as the detail', () => {
    const alert = show(
      { cause: 'sidecar', code: 'unauthorized', detail: 'Send "Authorization: Bearer <token>".' },
      'de',
    );
    expect(alert).toHaveTextContent('Der Matter-Sidecar hat das Token abgelehnt.');
    expect(alert).toHaveTextContent('Technisches Detail: Send "Authorization: Bearer <token>".');
  });

  it.each([
    ['no cause, from an older backend', {}],
    ['an unknown cause', { cause: 'flux_lost', detail: 'x' }],
    ['an unknown contract code', { cause: 'sidecar', code: 'flux_lost', detail: 'x' }],
  ])('shows the message for %s', (_name, error) => {
    const alert = show(error, 'de');
    expect(alert).toHaveTextContent(MESSAGE);
    expect(alert).not.toHaveTextContent(/status\.|Technisches Detail/);
  });

  it('has a text in both languages for every cause and contract code', () => {
    for (const copy of [MATTER_COPY.en, MATTER_COPY.de]) {
      expect(Object.keys(copy.status.errorCause).sort()).toEqual(
        CONNECTION_ERROR_CAUSES.filter((cause) => cause !== 'sidecar').sort(),
      );
      expect(Object.keys(copy.status.errorCode).sort()).toEqual([...ERROR_CODES].sort());
    }
  });
});
