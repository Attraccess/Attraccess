import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { IdentityCheckResultNotice } from './IdentityCheckResultNotice';

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key }),
}));
afterEach(cleanup);

function Location() {
  return <output>{useLocation().search}</output>;
}
const open = (search: string) =>
  render(
    <MemoryRouter initialEntries={[`/account${search}`]}>
      <IdentityCheckResultNotice />
      <Location />
    </MemoryRouter>,
  );

it.each([
  ['confirmed', 'ssoReturned'],
  ['SsoConfirmationMismatch', 'api.SsoConfirmationMismatch'],
  ['SsoConfirmationFailed', 'api.SsoConfirmationFailed'],
])('shows the result %s once, removes it from the URL and can be dismissed', (result, translation) => {
  open(`?section=profile&identityCheck=${result}`);
  expect(screen.getByRole('alert')).toHaveTextContent(`${translation}.title`);
  expect(screen.getByRole('status')).toHaveTextContent('?section=profile');
  expect(screen.getByRole('status')).not.toHaveTextContent('identityCheck');
  fireEvent.click(screen.getByRole('button', { name: 'dismiss' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each(['', '?identityCheck=Something%20else'])('shows nothing for %j', (search) => {
  open(search);
  expect(screen.queryByRole('alert')).toBeNull();
});
