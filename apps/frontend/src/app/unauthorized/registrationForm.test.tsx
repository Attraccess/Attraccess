import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RegistrationForm } from './registrationForm';
import { TestWrapper } from '../../test-utils/wrappers';
import en from './registrationForm.en.json';
import de from './registrationForm.de.json';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { ApiError } from '@attraccess/react-query-client';
import apiDe from '../../global-translations/api-errors.de.json';
import apiEn from '../../global-translations/api-errors.en.json';

const mutateMock = vi.fn();
const locale = vi.hoisted(() => ({ current: 'en' }));
const pending = vi.hoisted(() => ({ createAccount: false }));
const resend = vi.hoisted(() => ({
  mutate: vi.fn(),
  options: undefined as
    undefined | { onSuccess?: () => void; onError?: (error: unknown) => void; onSettled?: () => void },
}));
const change = vi.hoisted(() => ({
  mutate: vi.fn(),
  options: undefined as undefined | { onSuccess?: () => void; onError?: (error: unknown) => void },
}));
const createAccountOptions = vi.hoisted(() => ({
  current: undefined as undefined | { onSuccess?: () => void; onError?: (error: unknown) => void },
}));
const labels = { en, de };

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: (locales: Record<string, Record<string, unknown>>) => {
      const translations = locales[locale.current];
      const lookup = (key: string) =>
        key
          .split('.')
          .reduce<unknown>(
            (value, part) =>
              value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined,
            translations,
          );
      const t = (key: string, vars?: Record<string, unknown>) => {
        const value = lookup(key);
        if (typeof value !== 'string') return key;
        return Object.entries(vars ?? {}).reduce(
          (result, [name, replacement]) => result.replaceAll(`{{${name}}}`, String(replacement)),
          value,
        );
      };
      const tExists = (key: string) => lookup(key) !== undefined;
      return {
        language: locale.current,
        t,
        tExists,
      };
    },
  }))()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useResendVerificationEmailByCredentials: () => ({ mutate: vi.fn(), isPending: false }),
  useResendVerificationEmail: (_key: unknown, options: typeof resend.options) => {
    resend.options = options;
    return { mutate: resend.mutate, isPending: false };
  },
  useChangeUnverifiedEmail: (_key: unknown, options: typeof change.options) => {
    change.options = options;
    return { mutate: change.mutate, isPending: false };
  },
  useCreateOneUser: (_mutationKey: unknown, options: { onSuccess?: () => void }) => {
    createAccountOptions.current = options;
    return {
      mutate: mutateMock,
      isPending: pending.createAccount,
    };
  },
  useGetPublicPasswordPolicy: () => ({
    data: {
      minLength: 12,
      maxLength: 128,
      allowAllUnicode: true,
      requireUppercase: false,
      requireLowercase: false,
      requireDigit: false,
      requireSpecial: false,
      minZxcvbnScore: 3,
    },
  }),
  useFindManyKey: 'useFindManyKey',
  UseGetCurrentKeyFn: () => ['useGetCurrentKey'],
  UseFindManyKeyFn: () => ['useFindManyKey'],
  ApiError: class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly body: unknown,
    ) {
      super('ApiError');
    }
  },
  AuthenticationType: { LOCAL_PASSWORD: 'LOCAL_PASSWORD' },
}));

vi.mock('../../components/PasswordPolicyHints', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/PasswordPolicyHints')>()),
  PasswordPolicyHints: ({ serverErrors }: { serverErrors?: { code: string }[] }) => (
    <div data-testid="policy-hints">{serverErrors?.map((error) => error.code).join()}</div>
  ),
}));

function renderForm(alternatives?: React.ReactNode) {
  return render(<RegistrationForm alternatives={alternatives} />, { wrapper: TestWrapper });
}

describe('RegistrationForm', () => {
  beforeEach(() => {
    mutateMock.mockReset();
    locale.current = 'en';
    pending.createAccount = false;
    resend.mutate.mockReset();
    change.mutate.mockReset();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('shows username guidance text', async () => {
    renderForm();

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ready to create?');
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    expect(
      screen.getByText('3-32 characters. Allowed: letters, numbers, underscores, hyphens, and dots.'),
    ).toBeInTheDocument();
  });

  it('renders descriptive German navigation, field, and submit labels', () => {
    locale.current = 'de';
    renderForm();

    expect(screen.getByText(labels.de.hasAccount)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anmelden' })).toBeInTheDocument();
    expect(screen.getByLabelText(labels.de.username)).toBeInTheDocument();
    expect(screen.getByLabelText(labels.de.email)).toBeInTheDocument();
    expect(screen.getByLabelText(labels.de.password)).toBeInTheDocument();
    expect(screen.getByLabelText(labels.de.passwordConfirmation)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Konto erstellen' })).toBeInTheDocument();
  });

  it.each([
    ['en', 'Create account'],
    ['de', 'Konto erstellen'],
  ] as const)('keeps the %s create-account action visible and named while pending', (language, label) => {
    locale.current = language;
    pending.createAccount = true;
    renderForm();

    const button = screen.getByRole('button', { name: label });
    expect(button).toBeDisabled();
  });

  it('blocks invalid usernames and surfaces validation message', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText('Username'), 'john+qa');
    await user.type(screen.getByLabelText('Email address'), 'admin@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple-42');
    await user.type(screen.getByLabelText('Confirm your password'), 'correct-horse-battery-staple-42');

    expect(screen.getByText('Only letters, numbers, underscores, hyphens, and dots are allowed.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(mutateMock).not.toHaveBeenCalled();
  });

  it('submits trimmed, valid data', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText('Username'), '  Jane_Doe  ');
    await user.type(screen.getByLabelText('Email address'), ' test@example.com ');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple-42');
    await user.type(screen.getByLabelText('Confirm your password'), 'correct-horse-battery-staple-42');

    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(mutateMock).toHaveBeenCalledWith({
      body: {
        username: 'Jane_Doe',
        password: 'correct-horse-battery-staple-42',
        email: 'test@example.com',
        strategy: 'LOCAL_PASSWORD',
        // The confirmation email goes out in the language of the page.
        locale: 'en',
      },
    });
  });

  it('registers in German when the page is German, whatever the browser says', async () => {
    locale.current = 'de';
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText(de.username), 'jane');
    await user.type(screen.getByLabelText(de.email), 'test@example.com');
    await user.type(screen.getByLabelText(de.password), 'correct-horse-battery-staple-42');
    await user.type(screen.getByLabelText(de.passwordConfirmation), 'correct-horse-battery-staple-42');
    await user.click(screen.getByRole('button', { name: de.createAccountButton }));

    expect(mutateMock).toHaveBeenCalledWith({ body: expect.objectContaining({ locale: 'de' }) });
  });

  it('sends optional first and last name, trimmed, only when set', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText('Username'), 'ada');
    await user.type(screen.getByLabelText('Email address'), 'ada@example.com');
    await user.type(screen.getByLabelText('First name (optional)'), ' Ada ');
    await user.type(screen.getByLabelText('Last name (optional)'), 'Lovelace');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple-42');
    await user.type(screen.getByLabelText('Confirm your password'), 'correct-horse-battery-staple-42');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(mutateMock).toHaveBeenCalledWith({
      body: expect.objectContaining({ firstName: 'Ada', lastName: 'Lovelace' }),
    });
  });

  it('sends the account once when the button is pressed twice before the form shows the request', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText('Username'), 'jane');
    await user.type(screen.getByLabelText('Email address'), 'jane@example.org');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple-42');
    await user.type(screen.getByLabelText('Confirm your password'), 'correct-horse-battery-staple-42');
    await user.dblClick(screen.getByRole('button', { name: 'Create account' }));
    expect(mutateMock).toHaveBeenCalledTimes(1);

    act(() => createAccountOptions.current?.onError?.(new Error('offline')));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(mutateMock).toHaveBeenCalledTimes(2);
  });

  async function register(user: ReturnType<typeof userEvent.setup>, alternatives?: React.ReactNode) {
    renderForm(alternatives);
    await user.type(screen.getByLabelText('Username'), 'jane');
    await user.type(screen.getByLabelText('Email address'), 'jane@example.org');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple-42');
    await user.type(screen.getByLabelText('Confirm your password'), 'correct-horse-battery-staple-42');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    act(() => createAccountOptions.current?.onSuccess?.());
  }

  describe('errors', () => {
    const scrollIntoView = vi.fn();
    const FakeApiError = ApiError as unknown as new (status: number, body: unknown) => Error;
    const fail = (status: number, body: unknown) =>
      act(() => createAccountOptions.current?.onError?.(new FakeApiError(status, body)));

    /** What a screen reader is told on top of the focused field: the form's own status line, before the fields. */
    const announcement = () => screen.getAllByRole('status')[0].textContent;

    beforeEach(() => {
      scrollIntoView.mockReset();
      Element.prototype.scrollIntoView = scrollIntoView;
    });

    async function submit(user: ReturnType<typeof userEvent.setup>, labels: typeof en = en) {
      renderForm();
      await user.type(screen.getByLabelText(labels.username), 'jane');
      await user.type(screen.getByLabelText(labels.email), 'jane@example.org');
      await user.type(screen.getByLabelText(labels.password), 'correct-horse-battery-staple-42');
      await user.type(screen.getByLabelText(labels.passwordConfirmation), 'correct-horse-battery-staple-42');
      await user.click(screen.getByRole('button', { name: labels.createAccountButton }));
    }

    it.each([
      ['username', 400, 'Username already exists', 'Username already exists'],
      ['username', 400, 'Invalid username format', 'Invalid username format'],
      ['username', 400, 'Invalid username length', 'Invalid username length'],
      ['email', 400, 'Email already exists', 'Email already exists'],
      ['email', 403, 'ForbiddenSignupDomainException', 'ForbiddenSignupDomainException'],
      ['email', 400, ['email must be an email'], null],
    ] as const)('explains at the %s field: %s %s', async (field, status, message, apiKey) => {
      for (const [language, labels, api] of [
        ['en', en, apiEn],
        ['de', de, apiDe],
      ] as const) {
        locale.current = language;
        const user = userEvent.setup();
        await submit(user, labels);
        fail(status, { message });

        const input = screen.getByLabelText(labels[field]);
        expect(input).toHaveAccessibleDescription(
          expect.stringContaining(apiKey ? api[apiKey].description : labels.invalidEmail),
        );
        expect(input).toBeInvalid();
        expect(input).toHaveFocus();
        expect(scrollIntoView).toHaveBeenCalled();
        expect(screen.queryByRole('alert')).toBeNull();
        // Read with the field that took the focus; twice would be too much.
        expect(announcement()).toBe('');
        cleanup();
      }
    });

    it.each([
      ['Username already exists', 'Username', 'Email address'],
      ['Email already exists', 'Email address', 'Username'],
    ] as const)('keeps "%s" until that field changes, also in another language', async (message, own, other) => {
      const user = userEvent.setup();
      await submit(user);
      fail(400, { message });

      await user.type(screen.getByLabelText(other), 'x');
      expect(screen.getByLabelText(own)).toHaveAccessibleDescription(
        expect.stringContaining(apiEn[message].description),
      );
      locale.current = 'de';
      await user.type(screen.getByLabelText(other), 'x');
      const input = screen.getByLabelText(own === 'Username' ? de.username : de.email);
      expect(input).toHaveAccessibleDescription(expect.stringContaining(apiDe[message].description));
      await user.type(input, '2');
      expect(screen.queryByText(apiDe[message].description)).toBeNull();
      expect(input).toBeValid();
    });

    it('announces the error of a field that already has the focus', async () => {
      const user = userEvent.setup();
      await submit(user);
      await user.type(screen.getByLabelText('Email address'), '{Enter}');
      fail(400, { message: 'Email already exists' });
      expect(announcement()).toBe(apiEn['Email already exists'].description);
    });

    it.each([
      ['Email address', { message: 'Email already exists' }],
      ['Password', { message: 'x', policyErrors: [{ code: 'COMMON_PASSWORD' }] }],
    ])('ignores an answer about a value that changed while the request ran: %s', async (label, body) => {
      const user = userEvent.setup();
      await submit(user);
      await user.type(screen.getByLabelText(label), 'x');
      fail(400, body);
      expect(screen.getByLabelText('Email address')).toBeValid();
      expect(screen.getByTestId('policy-hints')).toBeEmptyDOMElement();
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('can be sent again after an answer that no longer counted', async () => {
      const user = userEvent.setup();
      await submit(user);
      await user.type(screen.getByLabelText('Email address'), 'x');
      fail(400, { message: 'Email already exists' });
      await user.click(screen.getByRole('button', { name: 'Create account' }));
      expect(mutateMock).toHaveBeenCalledTimes(2);
    });

    it.each(['Password', 'First name (optional)'])(
      'leaves the focus with whoever types in "%s" meanwhile',
      async (label) => {
        const user = userEvent.setup();
        await submit(user);
        await user.type(screen.getByLabelText(label), 'x');
        fail(400, { message: 'Username already exists' });
        expect(screen.getByLabelText(label)).toHaveFocus();
        expect(screen.getByLabelText('Username')).toBeInvalid();
        expect(announcement()).toBe(apiEn['Username already exists'].description);
      },
    );

    it('explains a license refusal in the form', async () => {
      await submit(userEvent.setup());
      fail(403, { message: 'x', code: LicenseRefusalCode.UsageLimitReached, usageLimits: ['users'] });
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/license/i);
      expect(alert.compareDocumentPosition(screen.getByRole('button', { name: 'Create account' }))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });

    it('does not blame the email field for another rejected value', async () => {
      await submit(userEvent.setup());
      fail(400, { message: ['firstName must be a string'] });
      expect(screen.getByRole('alert')).toHaveTextContent('firstName must be a string');
      expect(screen.getByLabelText('Email address')).toBeValid();
    });

    it('shows an error without a field above the button and removes it with the next attempt', async () => {
      const user = userEvent.setup();
      await submit(user);
      fail(429, { message: 'TooManyAuthAttempts', retryAfterSeconds: 30 });

      const alert = screen.getByRole('alert');
      const button = screen.getByRole('button', { name: 'Create account' });
      expect(alert).toHaveTextContent('Please wait 30 seconds');
      expect(scrollIntoView.mock.contexts[0]).toContainElement(alert);
      expect(alert.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

      await user.click(button);
      expect(mutateMock).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each([
      ['no connection', () => new TypeError('Failed to fetch'), 'serverUnreachable'],
      ['mail not set up', () => new FakeApiError(400, { message: 'MailNotConfiguredException' }), 'mailNotConfigured'],
    ] as const)('explains %s in the language of the visitor', async (_name, error, key) => {
      for (const [language, labels] of [
        ['en', en],
        ['de', de],
      ] as const) {
        locale.current = language;
        await submit(userEvent.setup(), labels);
        act(() => createAccountOptions.current?.onError?.(error()));
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent(labels.errors[key].title);
        expect(alert).toHaveTextContent(labels.errors[key].description);
        expect(alert).not.toHaveTextContent(/fetch|SMTP/);
        cleanup();
      }
    });

    it('fails at once without a connection instead of waiting for one', () => {
      renderForm();
      expect(createAccountOptions.current).toMatchObject({ networkMode: 'always' });
    });

    it('can be sent again unchanged, which removes the field error', async () => {
      const user = userEvent.setup();
      await submit(user);
      fail(403, { message: 'ForbiddenSignupDomainException' });
      await user.click(screen.getByRole('button', { name: 'Create account' }));
      expect(mutateMock).toHaveBeenCalledTimes(2);
      const email = screen.getByLabelText('Email address');
      expect(email).toBeValid();

      fail(403, { message: 'ForbiddenSignupDomainException' });
      expect(email).toHaveFocus();
    });

    it('brings rejected passwords into view at the password', async () => {
      const user = userEvent.setup();
      await submit(user);
      fail(400, { message: 'x', policyErrors: [{ code: 'COMMON_PASSWORD' }] });
      expect(screen.getByTestId('policy-hints')).toHaveTextContent('COMMON_PASSWORD');
      expect(scrollIntoView.mock.contexts[0]).toContainElement(screen.getByTestId('policy-hints'));
      // The keyboard of a phone would open over the message.
      expect(screen.getByLabelText('Password')).not.toHaveFocus();

      await user.click(screen.getByRole('button', { name: 'Create account' }));
      expect(screen.getByTestId('policy-hints')).toBeEmptyDOMElement();
    });

    it('explains an invalid address after leaving the field, not while typing', async () => {
      const user = userEvent.setup();
      renderForm();
      const email = screen.getByLabelText('Email address');
      await user.click(email);
      await user.tab();
      expect(screen.queryByText(en.invalidEmail)).toBeNull();

      await user.type(email, 'jane@example');
      expect(screen.queryByText(en.invalidEmail)).toBeNull();
      await user.tab();
      expect(screen.getByText(en.invalidEmail)).toBeInTheDocument();

      await user.type(screen.getByLabelText('Username'), 'jane');
      await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple-42');
      await user.type(screen.getByLabelText('Confirm your password'), 'correct-horse-battery-staple-42{Enter}');
      expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
      expect(mutateMock).not.toHaveBeenCalled();

      await user.type(email, '.org');
      expect(screen.queryByText(en.invalidEmail)).toBeNull();
    });

    it('waits for the end of a click before the message moves the clicked button', async () => {
      const user = userEvent.setup();
      renderForm();
      await user.type(screen.getByLabelText('Email address'), 'jane@example');
      const button = screen.getAllByRole('button', { name: 'Show password' })[0];
      await user.pointer({ keys: '[MouseLeft>]', target: button });
      expect(screen.getByLabelText('Email address')).not.toHaveFocus();
      expect(screen.queryByText(en.invalidEmail)).toBeNull();
      await user.pointer({ keys: '[/MouseLeft]', target: button });
      expect(await screen.findByText(en.invalidEmail)).toBeInTheDocument();
    });

    // On a touch screen the focus moves between lifting the finger and the click.
    it('waits for the click of a tap before the message moves the tapped button', async () => {
      const user = userEvent.setup();
      renderForm();
      const email = screen.getByLabelText('Email address');
      await user.type(email, 'jane@example');
      const button = screen.getAllByRole('button', { name: 'Show password' })[0];
      fireEvent.pointerDown(button, { button: 0, pointerType: 'touch' });
      fireEvent.pointerUp(button, { button: 0, pointerType: 'touch' });
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      act(() => email.blur());
      expect(screen.queryByText(en.invalidEmail)).toBeNull();
      fireEvent.click(button);
      expect(await screen.findByText(en.invalidEmail)).toBeInTheDocument();
    });

    it('shows the message after a tap that never becomes a click', async () => {
      const user = userEvent.setup();
      renderForm();
      const email = screen.getByLabelText('Email address');
      await user.type(email, 'jane@example');
      fireEvent.pointerDown(document.body, { button: 0, pointerType: 'touch' });
      fireEvent.pointerUp(document.body, { button: 0, pointerType: 'touch' });
      act(() => email.blur());
      expect(screen.queryByText(en.invalidEmail)).toBeNull();
      expect(await screen.findByText(en.invalidEmail)).toBeInTheDocument();
    });

    it('lets browsers fill in the username and the email address', () => {
      renderForm();
      expect(screen.getByLabelText('Username')).toHaveAttribute('autocomplete', 'username');
      expect(screen.getByLabelText('Email address')).toHaveAttribute('autocomplete', 'email');
    });
  });

  describe('after registering', () => {
    it('replaces the form with a focused check-your-email screen without 2FA or storage', async () => {
      const user = userEvent.setup();
      await register(user);

      const heading = screen.getByRole('heading', { level: 1, name: 'Check your email' });
      expect(heading).toHaveFocus();
      expect(screen.getByText('jane@example.org').tagName).toBe('STRONG');
      expect(screen.queryByRole('form')).toBeNull();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(screen.queryByText(/two-factor|2FA/i)).toBeNull();
      expect(sessionStorage.length).toBe(0);
      expect(localStorage.length).toBe(0);
      expect(screen.getByRole('button', { name: 'Resend email' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Change email address' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to sign in' })).toBeInTheDocument();
    });

    it('no longer offers the other ways to create an account', async () => {
      const user = userEvent.setup();
      const first = renderForm(<p>Other ways</p>);
      expect(screen.getByText('Other ways')).toBeInTheDocument();
      first.unmount();

      await register(user, <p>Other ways</p>);
      expect(screen.getByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
      expect(screen.queryByText('Other ways')).toBeNull();
    });

    it('links back to sign-in from "Back to sign in"', async () => {
      const user = userEvent.setup();
      await register(user);
      expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/');
    });

    it('resends to the shown address in one click and reports it as a status', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Resend email' }));
      expect(resend.mutate).toHaveBeenCalledWith({ body: { email: 'jane@example.org' } });

      act(() => {
        resend.options?.onSuccess?.();
        resend.options?.onSettled?.();
      });
      expect(screen.getByRole('status')).toHaveTextContent('If the account for jane@example.org is not activated yet');
      expect(screen.getByRole('status')).toHaveTextContent('Link requested');

      await user.click(screen.getByRole('button', { name: 'Resend email' }));
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('answers a resend neutrally in German', async () => {
      const user = userEvent.setup();
      await register(user);
      locale.current = 'de';
      await user.click(screen.getByTestId('resend-verification-button'));
      act(() => resend.options?.onSuccess?.());
      expect(screen.getByRole('status')).toHaveTextContent('Link angefordert');
      expect(screen.getByRole('status')).toHaveTextContent(
        'Wenn das Konto für jane@example.org noch nicht aktiviert ist',
      );
    });

    it('announces a translated resend error', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Resend email' }));

      act(() =>
        resend.options?.onError?.({ message: 'x', body: { message: 'TooManyAuthAttempts', retryAfterSeconds: 30 } }),
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts');
      expect(screen.getByRole('alert')).toHaveTextContent('30');
    });

    it('changes the address with the registration credentials and shows the new one', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), ' new@example.org ');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));

      expect(change.mutate).toHaveBeenCalledWith({
        body: { identifier: 'jane', password: 'correct-horse-battery-staple-42', newEmail: 'new@example.org' },
      });
      act(() => change.options?.onSuccess?.());

      expect(screen.getByText('new@example.org', { selector: 'strong' })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('We sent a new activation link to new@example.org.');
      expect(screen.queryByLabelText('New email address')).toBeNull();
      expect(sessionStorage.length + localStorage.length).toBe(0);
    });

    it('shows a change error inline and keeps the form, and cancel returns to the confirmation', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'taken@example.org');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));

      act(() => change.options?.onError?.({ message: 'x', body: { message: 'Email already exists' } }));
      expect(screen.getByRole('alert')).toHaveTextContent('Email already in use');
      expect(screen.getByLabelText('New email address')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByLabelText('New email address')).toBeNull();
      expect(screen.getByText('jane@example.org', { selector: 'strong' })).toBeInTheDocument();
    });

    it.each([
      ['TooManyAuthAttempts', apiEn.TooManyAuthAttempts.title],
      ['EmailSendFailed', apiEn.EmailSendFailed.title],
      ['ForbiddenSignupDomainException', apiEn.ForbiddenSignupDomainException.title],
      ['UnverifiedEmailChangeNotAllowed', apiEn.UnverifiedEmailChangeNotAllowed.title],
    ])('translates a %s change error inline', async (message, title) => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'new@example.org');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));

      act(() => change.options?.onError?.({ message: 'x', body: { message } }));
      expect(screen.getByRole('alert')).toHaveTextContent(title);
    });

    it("shows the server's message for an untranslated change error, not the error object", async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'new@example.org');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));

      act(() => change.options?.onError?.({ message: 'ApiError: Bad Request', body: { message: 'Something odd' } }));
      expect(screen.getByRole('alert')).toHaveTextContent('Something odd');
      expect(screen.getByRole('alert')).not.toHaveTextContent('ApiError');
    });

    it('shows the address that was submitted, even when the field changed while the request ran', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      const field = screen.getByLabelText('New email address');
      await user.type(field, 'new@example.org');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));
      await user.type(field, 'x');

      act(() => change.options?.onSuccess?.());
      expect(screen.getByText('new@example.org', { selector: 'strong' })).toBeInTheDocument();
    });

    it('does not submit an invalid new address', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'not-an-email');
      expect(screen.getByRole('button', { name: 'Send activation link' })).toBeDisabled();
      expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
      await user.keyboard('{Enter}');
      expect(change.mutate).not.toHaveBeenCalled();
    });

    it('closes the change form on Escape without sending anything', async () => {
      const user = userEvent.setup();
      await register(user);
      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'half@exam');
      await user.keyboard('{Escape}');
      expect(screen.queryByLabelText('New email address')).toBeNull();
      expect(change.mutate).not.toHaveBeenCalled();
      expect(screen.getByText('jane@example.org', { selector: 'strong' })).toBeInTheDocument();
    });

    it('is fully translated in German', async () => {
      locale.current = 'de';
      const user = userEvent.setup();
      renderForm();
      await user.type(screen.getByLabelText(de.username), 'jane');
      await user.type(screen.getByLabelText(de.email), 'jane@example.org');
      await user.type(screen.getByLabelText(de.password), 'correct-horse-battery-staple-42');
      await user.type(screen.getByLabelText(de.passwordConfirmation), 'correct-horse-battery-staple-42');
      await user.click(screen.getByRole('button', { name: de.createAccountButton }));
      act(() => createAccountOptions.current?.onSuccess?.());

      expect(screen.getByRole('heading', { name: 'Prüfen Sie Ihre E-Mails' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'E-Mail erneut senden' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'E-Mail-Adresse ändern' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Zurück zur Anmeldung' })).toBeInTheDocument();
    });
  });
});
