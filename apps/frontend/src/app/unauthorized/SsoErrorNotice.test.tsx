import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SsoErrorNotice } from './SsoErrorNotice';

// Resolves dotted keys against the real api-errors translations the component passes in.
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: ({ en }: { en: Record<string, unknown> }) => ({
    t: (key: string) =>
      key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en) as string,
  }),
}));

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function show(search: string) {
  return render(
    <MemoryRouter initialEntries={[`/${search}`]}>
      <SsoErrorNotice />
      <Search />
    </MemoryRouter>,
  );
}

describe('SsoErrorNotice', () => {
  afterEach(cleanup);

  it('shows the translated reason of a refused SSO sign-in and removes the parameter', () => {
    show('?ssoError=UserDisabledException&keep=1');

    expect(screen.getByRole('alert')).toHaveTextContent('Account disabled');
    expect(screen.getByRole('alert')).toHaveTextContent('Your account has been disabled. Contact an administrator.');
    expect(screen.getByTestId('search')).toHaveTextContent('?keep=1');
  });

  it.each([
    ['SsoSignInCancelled', 'Sign-in not completed'],
    ['SsoSignInUnavailable', 'Sign-in not available'],
    ['SsoSignInFailed', 'Sign-in failed'],
  ])('explains %s', (code, title) => {
    show(`?ssoError=${code}`);

    expect(screen.getByRole('alert')).toHaveTextContent(title);
    expect(screen.getByTestId('search')).toBeEmptyDOMElement();
  });

  it('can be dismissed', async () => {
    show('?ssoError=UserDisabledException');

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores unknown values, but still removes them', () => {
    show('?ssoError=%3Cscript%3E');

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('search')).toBeEmptyDOMElement();
  });

  it('shows nothing without the parameter', () => {
    show('');

    expect(screen.queryByRole('alert')).toBeNull();
  });
});
