import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { DeviceActionRunDto } from '@attraccess/react-query-client';
import { afterEach, expect, it } from 'vitest';
import { ActionOutcome } from './ActionOutcome';

const run = (outcome: string, reason: string | null = null) =>
  ({ outcome, reason, durationMs: 1200 }) as DeviceActionRunDto;
afterEach(() => {
  cleanup();
  act(() => useTranslationState.setState({ language: 'en' }));
});

it.each([
  ['confirmed', 'Confirmed'],
  ['sent', 'Sent'],
  ['rejected', 'Rejected'],
  ['unconfirmed', 'Not confirmed'],
  ['refused', 'Not sent'],
  ['unreachable', 'Unreachable'],
])('names the outcome %s in words', (outcome, label) => {
  render(<ActionOutcome actionName="Unlock" result={run(outcome)} />);
  expect(screen.getByText(label)).toBeInTheDocument();
});

it('shows a sentence of the device in the language of the person', () => {
  act(() => useTranslationState.setState({ language: 'de' }));
  const reasonText = { en: 'The printer refused.', de: 'Der Drucker hat abgelehnt.' };
  render(<ActionOutcome actionName="Start" result={{ ...run('refused', reasonText.en), reasonText }} />);
  expect(screen.getByText('Der Drucker hat abgelehnt.')).toBeInTheDocument();
  expect(screen.queryByText('The printer refused.')).toBeNull();
});

it('names the outcome in German, and why it did not work', () => {
  act(() => useTranslationState.setState({ language: 'de' }));
  render(<ActionOutcome actionName="Öffnen" result={run('unconfirmed', 'device_unreachable')} />);
  expect(screen.getByText('Nicht bestätigt')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('vielleicht hat es sie trotzdem ausgeführt (1.2 s)');
  expect(screen.getByText('Das Gerät antwortet nicht')).toBeInTheDocument();
});
