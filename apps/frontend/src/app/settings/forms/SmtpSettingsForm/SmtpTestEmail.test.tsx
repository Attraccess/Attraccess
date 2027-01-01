import '@testing-library/jest-dom/vitest';
import { SmtpFailureCode } from '@attraccess/application-models';
import { ApiError, SmtpServiceType } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import de from './de.json';
import en from './en.json';
import { SmtpErrorAlert } from './SmtpErrorAlert';
import { SmtpTestEmail } from './SmtpTestEmail';

const request = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useSendFirstTimeSetupTestEmail: (_key: unknown, options: object) => useMutation({ mutationFn: request, ...options }),
}));

const SMTP = { service: SmtpServiceType.SMTP, host: 'mail.example', port: 587, secure: false, from: 'a@example.com' };
const refusal = (status: number, body: object) =>
  new ApiError(
    { method: 'POST', url: '/' },
    { url: '/', ok: false, status, statusText: '', body: { statusCode: status, ...body } },
    'refused',
  );
const closed = vi.fn();
const sent = vi.fn();
const validate = vi.fn();
const form = (smtp = SMTP) => (
  <QueryClientProvider client={queryClient}>
    <SmtpTestEmail smtp={smtp} validateSettings={validate} showsResult onSend={sent} onSetupClosed={closed} />
  </QueryClientProvider>
);
let queryClient: QueryClient;
const recipient = () => screen.getByLabelText(en.test.recipient.label);
const send = () => userEvent.setup().click(screen.getByRole('button', { name: en.test.send }));

beforeEach(() => {
  vi.clearAllMocks();
  request.mockReset().mockResolvedValue(undefined);
  validate.mockReturnValue(true);
  queryClient = new QueryClient();
});
afterEach(cleanup);

it('sends the values in the form to the entered address and announces the result', async () => {
  const user = userEvent.setup();
  render(form());
  await user.type(recipient(), ' me@example.org ');
  await send();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('on its way to me@example.org'));
  expect(request.mock.calls[0][0]).toEqual({ body: { smtp: SMTP, recipient: 'me@example.org', language: 'en' } });
});

it.each(['first.last+tag@mail.example.org', 'jörg@müller.example', "o'neil@xn--mller-kva.example"])(
  'accepts the recipient %s',
  async (address) => {
    render(form());
    await userEvent.setup().type(recipient(), address);
    await send();
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(sent).toHaveBeenCalledOnce();
  },
);

it('sends with Enter in the address field instead of going on', async () => {
  render(form());
  await userEvent.setup().type(recipient(), 'me@example.org{Enter}');
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
});

it.each([
  '',
  'nobody',
  'a@example.org, b@example.org',
  'Me <me@example.org>',
  'me@example.o',
  'me@example..org',
  'me@example.org.',
  '.me@example.org',
  'me@192.168.1.5',
])('explains the recipient "%s" at the field without a request', async (address) => {
  render(form());
  if (address) await userEvent.setup().type(recipient(), address);
  await send();
  expect(screen.getByText(en.test.recipient.invalid)).toBeInTheDocument();
  expect(recipient()).toHaveFocus();
  expect(request).not.toHaveBeenCalled();
});

it('sends nothing while mail fields are missing', async () => {
  validate.mockReturnValue(false);
  render(form());
  await userEvent.setup().type(recipient(), 'me@example.org');
  await send();
  expect(validate).toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('takes the result away when a mail field or the recipient changes', async () => {
  request.mockRejectedValue(refusal(400, { code: SmtpFailureCode.ConnectionRefused }));
  const view = render(form());
  await userEvent.setup().type(recipient(), 'me@example.org');
  await send();
  const title = en.failure.SMTP_CONNECTION_REFUSED.title;
  expect(await screen.findByText(title)).toBeInTheDocument();
  view.rerender(form({ ...SMTP, port: 2525 }));
  expect(screen.queryByText(title)).not.toBeInTheDocument();
  view.rerender(form());
  await userEvent.setup().type(recipient(), 'x');
  expect(screen.queryByText(title)).not.toBeInTheDocument();
});

it('leaves the step when the setup was finished elsewhere', async () => {
  request.mockRejectedValue(refusal(403, { message: 'First-time setup is no longer available' }));
  render(form());
  await userEvent.setup().type(recipient(), 'me@example.org');
  await send();
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
});

it.each(Object.values(SmtpFailureCode))('has its own words for %s in both languages', (code) => {
  for (const texts of [en, de]) {
    expect(texts.failure[code].title).toBeTruthy();
    expect(texts.failure[code].description).toBeTruthy();
  }
  render(<SmtpErrorAlert error={refusal(400, { code, message: 'raw server answer' })} />);
  expect(screen.getByText(en.failure[code].title)).toBeInTheDocument();
  expect(screen.queryByText(/raw server answer/)).not.toBeInTheDocument();
});

it('blames the From address when the mail of "Next" to it is refused', () => {
  render(<SmtpErrorAlert error={refusal(400, { code: SmtpFailureCode.RecipientRefused })} isSentToSender />);
  expect(screen.getByText(en.failure.SMTP_SENDER_REFUSED.title)).toBeInTheDocument();
});

it('says how long to wait after too many tests', () => {
  render(<SmtpErrorAlert error={refusal(429, { message: 'TooManyAuthAttempts', retryAfterSeconds: 1230 })} />);
  expect(screen.getByText('Wait about 21 min, then try again.')).toBeInTheDocument();
});
