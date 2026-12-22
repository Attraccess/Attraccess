import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailForm } from './index';
import { QueryWrapper } from '../../../test-utils/wrappers';

const mutateAsync = vi.fn();
const identity = vi.hoisted(() => ({ options: {} as object, refetch: vi.fn() }));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useChangeMyEmail: () => ({ mutateAsync, isPending: false }),
  useGetCurrent: () => ({ data: { email: 'current@example.com' }, isLoading: false }),
  useGetIdentityCheckOptions: () => ({ data: identity.options, isError: false, refetch: identity.refetch }),
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({
      t: (key: string) =>
        ({
          'email.currentLabel': 'Current email',
          'email.newLabel': 'New email',
          'actions.save': 'Save',
          'actions.cancel': 'Cancel',
          'actions.confirm': 'Change email',
          'modal.title': 'Confirm email change',
          'modal.warning': 'Sign-in warning',
        })[key] ?? key,
    }),
  }))()),
}));

vi.mock('@heroui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@heroui/react')>()),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Label: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
  TextField: ({
    children,
    value,
    onChange,
  }: {
    children: React.ReactNode;
    value: string;
    onChange?: (value: string) => void;
  }) => (
    <div data-value={value} onChange={(event) => onChange?.((event.target as HTMLInputElement).value)}>
      {children}
    </div>
  ),
}));

vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), apiError: vi.fn() }),
}));

describe('EmailForm', () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    identity.options = { requirement: 'not_required', methods: [], twoFactorCodeRequired: false };
  });

  it('requires confirmation before changing the email address', async () => {
    const user = userEvent.setup();
    render(<EmailForm />, { wrapper: QueryWrapper });

    expect(screen.getByText('Current email').parentElement).toHaveAttribute('data-value', 'current@example.com');

    await user.type(screen.getAllByRole('textbox')[1], 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Sign-in warning')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();

    // A refusal closes the dialog too: what has to be corrected is in the form behind it.
    mutateAsync.mockRejectedValueOnce(new Error('request failed'));
    await user.click(screen.getByRole('button', { name: 'Change email' }));
    expect(mutateAsync).toHaveBeenCalledWith({ body: { email: 'new@example.com' } });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getAllByRole('textbox')[1]).toBeInTheDocument();
  });

  it('cannot save the address the account already has', async () => {
    const user = userEvent.setup();
    render(<EmailForm />, { wrapper: QueryWrapper });
    await user.type(screen.getAllByRole('textbox')[1], 'Current@example.com ');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('sends the password with the change, and cannot save without it', async () => {
    identity.options = { requirement: 'required', methods: ['password'], twoFactorCodeRequired: false };
    mutateAsync.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const { container } = render(<EmailForm />, { wrapper: QueryWrapper });
    await user.type(screen.getAllByRole('textbox')[1], 'new@example.com');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await user.type(container.querySelector('input[autocomplete="current-password"]') as HTMLInputElement, 'old');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'Change email' }));

    expect(mutateAsync).toHaveBeenCalledWith({
      body: { email: 'new@example.com', identityCheck: { method: 'password', currentPassword: 'old' } },
    });
  });
});
