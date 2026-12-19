import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { CommissioningErrors } from './CommissioningErrors';

afterEach(() => {
  cleanup();
  act(() => useTranslationState.getState().setLanguage('en'));
});

it('translates the host-key scan failure with its controller address', () => {
  act(() => useTranslationState.getState().setLanguage('de'));
  const { container } = render(
    <CommissioningErrors
      errorMessages={[
        'The controller at 192.168.224.10 refused the connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.',
      ]}
    />,
  );
  const text = container.textContent ?? '';
  expect(text).toContain('192.168.224.10');
  expect(text).toContain('Die Steuerung unter 192.168.224.10');
  expect(text).not.toContain('refused the connection');
});

it('keeps a message it has no translation for', () => {
  act(() => useTranslationState.getState().setLanguage('de'));
  render(<CommissioningErrors errorMessages={['Something new from the server.']} />);
  expect(screen.getByText('Something new from the server.')).toBeTruthy();
});
