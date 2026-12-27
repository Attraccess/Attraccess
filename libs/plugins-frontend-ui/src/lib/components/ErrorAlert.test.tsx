import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useTranslationState } from '../i18n';
import { ErrorAlert } from './ErrorAlert';

afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

it('says the message in the language of the page, and the plain one when the server sent only that', () => {
  const both = Object.assign(new Error('Taken'), { text: { en: 'Taken', de: 'Vergeben' } });
  const { rerender } = render(<ErrorAlert error={both} />);
  expect(screen.getByRole('alert').textContent).toContain('Taken');
  act(() => useTranslationState.setState({ language: 'de' }));
  expect(screen.getByRole('alert').textContent).toContain('Vergeben');
  rerender(<ErrorAlert error={new Error('Failed')} />);
  expect(screen.getByRole('alert').textContent).toContain('Failed');
  rerender(<ErrorAlert error={null} />);
  expect(screen.queryByRole('alert')).toBeNull();
});
