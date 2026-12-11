import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PasswordInput } from './PasswordInput';

function Harness({ onValueChange }: { onValueChange?: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <>
      <PasswordInput
        label="Current password"
        value={value}
        onChange={setValue}
        onValueChange={onValueChange}
        autoComplete="current-password"
        data-cy="pw"
      />
      <output data-cy="stored">{value}</output>
    </>
  );
}

describe('PasswordInput', () => {
  // Regression: the field used to mask by rewriting its own controlled value,
  // so key-by-key typing accumulated bullet characters into the stored value
  // ('secret' became '•••••t'). A single fireEvent.change would not catch it.
  it('stores the literal characters when typed one key at a time', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Harness onValueChange={onValueChange} />);

    await user.type(screen.getByLabelText('Current password'), 'secret');

    expect(screen.getByText('secret')).toBeInTheDocument();
    expect(screen.queryByText(/•/)).not.toBeInTheDocument();
    expect(onValueChange).toHaveBeenLastCalledWith('secret');
  });

  it('masks via the input type and toggles it on reveal and hide', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const input = screen.getByLabelText('Current password');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'current-password');
    expect(input).toHaveAttribute('data-cy', 'pw');

    const toggle = screen.getByRole('button', { name: 'Show password' });
    await user.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    // A toggle keeps its name; aria-pressed carries the state.
    expect(toggle).toHaveAccessibleName('Show password');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await user.click(toggle);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('reports the reveal state on the toggle and can keep password managers off the field', async () => {
    const user = userEvent.setup();
    render(
      <PasswordInput
        aria-label="Wi-Fi password"
        autoComplete="new-password"
        ignorePasswordManagers
        toggleDataCy="eye"
      />,
    );

    const input = screen.getByLabelText('Wi-Fi password');
    expect(input).toHaveAttribute('data-1p-ignore');
    expect(input).toHaveAttribute('data-lpignore', 'true');
    expect(input).toHaveAttribute('spellcheck', 'false');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('data-cy', 'eye');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('reaches the reveal toggle in one tab stop after the field', async () => {
    const user = userEvent.setup();
    render(
      <>
        <PasswordInput aria-label="Password" autoComplete="current-password" />
        <button type="button">After</button>
      </>,
    );
    await user.click(screen.getByLabelText('Password'));
    await user.tab();
    expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });

  it('leaves password managers alone by default', () => {
    render(<PasswordInput aria-label="Password" autoComplete="current-password" />);
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('data-1p-ignore');
  });

  it('renders the description and the error message', () => {
    render(
      <PasswordInput
        aria-label="New password"
        autoComplete="new-password"
        description="At least 12 characters"
        errorMessage="Too short"
        isInvalid
      />,
    );

    expect(screen.getByText('At least 12 characters')).toBeInTheDocument();
    expect(screen.getByText('Too short')).toBeInTheDocument();
  });
});
