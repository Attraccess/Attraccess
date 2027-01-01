import '@testing-library/jest-dom/vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PasswordField } from './PasswordField';

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key }),
  }))()),
  ...(await (() => ({
    PasswordInput: ({
      label,
      value,
      onValueChange,
    }: {
      label: string;
      value: string;
      onValueChange: (value: string) => void;
    }) => (
      <label>
        {label}
        <input value={value} onChange={(event) => onValueChange(event.target.value)} />
      </label>
    ),
  }))()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetPublicPasswordPolicy: () => ({ data: undefined }),
}));

vi.mock('../PasswordPolicyHints', () => ({
  PasswordPolicyHints: () => <div data-testid="password-policy-hints" />,
}));

describe('PasswordField', () => {
  it('shows the password requirements before anything is typed', () => {
    render(<PasswordField value="" onValueChange={vi.fn()} passwordLabel="New password" />);

    expect(screen.getByTestId('password-policy-hints')).toBeInTheDocument();
  });

  it('hides the password requirements when hints are disabled', () => {
    render(<PasswordField value="secret" onValueChange={vi.fn()} hintsHidden />);

    expect(screen.queryByTestId('password-policy-hints')).not.toBeInTheDocument();
  });

  // Users took a generated password without saving it anywhere, so the form must not offer one.
  it('does not offer to generate a password', () => {
    render(
      <PasswordField
        value=""
        onValueChange={vi.fn()}
        showConfirmation
        confirmationValue=""
        onConfirmationChange={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
