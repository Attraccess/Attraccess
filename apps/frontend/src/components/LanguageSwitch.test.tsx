import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { LanguageSwitch } from './LanguageSwitch';

beforeEach(() => useTranslationState.setState({ language: 'en', explicitLanguage: undefined }));

describe('LanguageSwitch', () => {
  it('opens with the keyboard, marks the current language and changes it', async () => {
    const user = userEvent.setup();
    render(<LanguageSwitch />);
    const button = screen.getByRole('button', { name: 'Language: EN' });
    expect(button).toHaveTextContent('EN');

    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('menuitemradio', { name: 'Deutsch' }));

    expect(useTranslationState.getState().explicitLanguage).toBe('de');
    expect(screen.getByRole('button', { name: 'Sprache: DE' })).toHaveTextContent('DE');
  });
});
