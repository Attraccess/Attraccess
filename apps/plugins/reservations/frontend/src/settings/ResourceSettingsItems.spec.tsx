import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, renderWithProviders } from '../test-utils';
import { BookingSettingsItem } from './BookingSettingsItem';
import { CheckInSettingsItem } from './CheckInSettingsItem';
import { HoursSettingsItem } from './HoursSettingsItem';
import { LimitsSettingsItem } from './LimitsSettingsItem';
import { ResourceSettingsForm } from './ResourceSettingsForm';
import { RulesSettingsItem } from './RulesSettingsItem';
import { changedFields, toValues } from './settingsValues';

const settings = {
  resourceId: 3,
  isDoor: false,
  enabled: true,
  approvalRequired: false,
  timeStepMinutes: 15,
  minDurationMinutes: 15,
  maxDurationMinutes: 240,
  maxAdvanceDays: 30,
  minLeadMinutes: 0,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  maxActiveBookingsPerUser: 3,
  whoCanBook: 'can-start',
  confirmWindowMinutes: 60,
  checkInEnabled: true,
  checkInGraceMinutes: 15,
  earlyCheckInMinutes: 15,
  handoverReminderMinutes: 15,
  bookableHours: {},
};

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('reservation settings items', () => {
  it('renders nothing for users who do not manage the resource (403)', async () => {
    const calls = mockFetch({
      'GET /resources/3/settings': () => ({ status: 403, body: { code: 'FORBIDDEN', message: 'no' } }),
    });
    const { container } = renderWithProviders(<BookingSettingsItem resourceId={3} />);
    // While the request runs a spinner shows; once the 403 has settled nothing is left.
    expect(container.querySelector('[data-cy="reservations-settings-loading"]')).toBeInTheDocument();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(calls).toHaveLength(1);
  });

  it('warns with the booking count before disabling and then saves with cancelFutureBookings', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/settings': settings,
      'GET /resources/3/settings/future-bookings-count': { count: 4 },
      'PUT /resources/3/settings': { settings: { ...settings, enabled: false }, cancelledBookings: 4 },
    });
    renderWithProviders(<BookingSettingsItem resourceId={3} />);
    await user.click(await screen.findByRole('switch', { name: /Enable reservations/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const warning = await screen.findByRole('alertdialog');
    expect(warning).toHaveTextContent('4 upcoming bookings');
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Disable and cancel 4 bookings' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.body).toEqual({ enabled: false, cancelFutureBookings: true });
  });

  it('enables Save while a number is still being typed, not only after the field lost focus', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(<RulesSettingsItem resourceId={3} />);
    const field = await screen.findByRole('textbox', { name: 'Minimum duration (minutes)' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(field);
    await user.type(field, '30');
    expect(field).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('saves without a warning when no future bookings exist', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/settings': settings,
      'GET /resources/3/settings/future-bookings-count': { count: 0 },
      'PUT /resources/3/settings': { settings: { ...settings, enabled: false }, cancelledBookings: 0 },
    });
    renderWithProviders(<BookingSettingsItem resourceId={3} />);
    await user.click(await screen.findByRole('switch', { name: /Enable reservations/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Settings saved')).toBeInTheDocument();
    const put = calls.find((call) => call.method === 'PUT');
    expect((put?.body as Record<string, unknown>).cancelFutureBookings).toBeUndefined();
  });

  it('offers no check-in settings for a door and says why', async () => {
    mockFetch({ 'GET /resources/3/settings': { ...settings, isDoor: true, checkInEnabled: false } });
    renderWithProviders(<CheckInSettingsItem resourceId={3} />);
    expect(await screen.findByText(/Bookings of a door need no check-in/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Check-in grace/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('offers no check-in switch for a door and does not send check-in when saving', async () => {
    const user = userEvent.setup();
    const door = { ...settings, isDoor: true, checkInEnabled: false };
    const calls = mockFetch({
      'GET /resources/3/settings': door,
      'PUT /resources/3/settings': { settings: { ...door, approvalRequired: true }, cancelledBookings: 0 },
    });
    renderWithProviders(<BookingSettingsItem resourceId={3} />);
    await user.click(await screen.findByRole('switch', { name: /need approval/ }));
    expect(screen.queryByRole('switch', { name: /Require check-in/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Settings saved')).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ approvalRequired: true });
  });

  it('adds and removes a bookable-hours range for a weekday', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(<HoursSettingsItem resourceId={3} />);
    const adds = await screen.findAllByRole('button', { name: /Add range/ });
    await user.click(adds[0]);
    expect(screen.getByDisplayValue('09:00')).toBeInTheDocument();
    expect(screen.getByDisplayValue('17:00')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'From (Monday, range 1)' })).toHaveValue('09:00');
    expect(screen.getByRole('textbox', { name: 'Until (Monday, range 1)' })).toHaveValue('17:00');
    await user.click(screen.getByRole('button', { name: 'Remove range 1 on Monday' }));
    expect(screen.queryByDisplayValue('09:00')).not.toBeInTheDocument();
  });

  it('keeps Save disabled until something changed', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(<BookingSettingsItem resourceId={3} />);
    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole('switch', { name: /need approval/ }));
    expect(save).toBeEnabled();
    await user.click(screen.getByRole('switch', { name: /need approval/ }));
    expect(save).toBeDisabled();
  });

  it('shows a visible error message for an invalid number', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(<RulesSettingsItem resourceId={3} />);
    const input = await screen.findByRole('textbox', { name: /Time step/ });
    await user.clear(input);
    await user.type(input, '7');
    await user.tab();
    const field = document.querySelector('[data-cy="reservations-setting-timeStepMinutes"]');
    // HeroUI hides the description of invalid fields, so the message has to live in the error slot.
    expect(field?.querySelector('[data-slot="field-error"]')).toHaveTextContent('must divide 1440');
  });

  it('switches Enable back on when the disable warning is cancelled', async () => {
    const user = userEvent.setup();
    mockFetch({
      'GET /resources/3/settings': settings,
      'GET /resources/3/settings/future-bookings-count': { count: 4 },
    });
    renderWithProviders(<BookingSettingsItem resourceId={3} />);
    const toggle = await screen.findByRole('switch', { name: /Enable reservations/ });
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: /Enable reservations/ })).toBeChecked());
  });

  it('saves an item with only its own fields and shows what the server saved at once', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/settings': settings,
      // The server merges the sent fields under its lock and answers with the whole result.
      'PUT /resources/3/settings': {
        settings: { ...settings, bufferBeforeMinutes: 10, maxDurationMinutes: 120 },
        cancelledBookings: 0,
      },
    });
    renderWithProviders(
      <>
        <RulesSettingsItem resourceId={3} />
        <LimitsSettingsItem resourceId={3} />
      </>,
    );
    const input = await screen.findByRole('textbox', { name: /Buffer before/ });
    await user.clear(input);
    await user.type(input, '10');
    await user.tab();
    // Reads after the save never answer, so what the fields show can only come from the answer of the save.
    const answered = globalThis.fetch;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      (init?.method ?? 'GET') === 'GET' && calls.some((call) => call.method === 'PUT')
        ? new Promise(() => undefined)
        : answered(input, init),
    );
    await user.click(screen.getAllByRole('button', { name: 'Save' })[1]);
    expect(await screen.findByText('Settings saved')).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ bufferBeforeMinutes: 10 });
    // The other item shows the duration another manager saved, from the answer of the save.
    // The success dialog hides the page from the accessibility tree while it is open.
    expect(screen.getByRole('textbox', { name: 'Maximum duration (minutes)', hidden: true })).toHaveValue('120');
    expect(screen.getByRole('textbox', { name: /Buffer before/, hidden: true })).toHaveValue('10');
  });

  it('sends only the changed field of an item, so a field another manager changed meanwhile stays', async () => {
    const user = userEvent.setup();
    // Another manager narrowed who can book; this page learns it from the answer of its own Limits save.
    const elsewhere = { ...settings, whoCanBook: 'managers-only', bufferBeforeMinutes: 10 };
    const calls = mockFetch({
      'GET /resources/3/settings': settings,
      'PUT /resources/3/settings': (call: { body: unknown }) => ({
        body: { settings: { ...elsewhere, ...(call.body as object) }, cancelledBookings: 0 },
      }),
    });
    renderWithProviders(
      <>
        <BookingSettingsItem resourceId={3} />
        <LimitsSettingsItem resourceId={3} />
      </>,
    );
    await user.click(await screen.findByRole('switch', { name: /need approval/ }));
    const buffer = screen.getByRole('textbox', { name: /Buffer before/ });
    await user.clear(buffer);
    await user.type(buffer, '10');
    await user.tab();
    await user.click(screen.getAllByRole('button', { name: 'Save' })[1]);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Settings saved')).toBeInTheDocument();
    const puts = calls.filter((call) => call.method === 'PUT');
    expect(puts.map((call) => call.body)).toEqual([{ bufferBeforeMinutes: 10 }, { approvalRequired: true }]);
  });

  it("keeps an item's unsaved edit while another item saves", async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/settings': settings,
      'PUT /resources/3/settings': { settings: { ...settings, bufferBeforeMinutes: 10 }, cancelledBookings: 0 },
    });
    renderWithProviders(
      <>
        <RulesSettingsItem resourceId={3} />
        <LimitsSettingsItem resourceId={3} />
      </>,
    );
    const duration = await screen.findByRole('textbox', { name: 'Minimum duration (minutes)' });
    await user.clear(duration);
    await user.type(duration, '30');
    await user.tab();
    const buffer = screen.getByRole('textbox', { name: /Buffer before/ });
    await user.clear(buffer);
    await user.type(buffer, '10');
    await user.tab();
    const [rulesSave, limitsSave] = screen.getAllByRole('button', { name: 'Save' });
    await user.click(limitsSave);
    expect(await screen.findByText('Settings saved')).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'PUT')?.body).not.toHaveProperty('minDurationMinutes');
    // The success dialog hides the page from the accessibility tree while it is open.
    expect(screen.getByRole('textbox', { name: 'Minimum duration (minutes)', hidden: true })).toHaveValue('30');
    expect(rulesSave).toBeEnabled();
  });

  it('enables Save of an item even while another item holds invalid input', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(
      <>
        <RulesSettingsItem resourceId={3} />
        <LimitsSettingsItem resourceId={3} />
      </>,
    );
    const step = await screen.findByRole('textbox', { name: /Time step/ });
    await user.clear(step);
    await user.type(step, '7');
    await user.tab();
    const buffer = screen.getByRole('textbox', { name: /Buffer before/ });
    await user.clear(buffer);
    await user.type(buffer, '10');
    await user.tab();
    const [rulesSave, limitsSave] = screen.getAllByRole('button', { name: 'Save' });
    expect(rulesSave).toBeDisabled();
    expect(limitsSave).toBeEnabled();
  });

  it('shows every item in the fallback form under its heading with a Save button each', async () => {
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(<ResourceSettingsForm resourceId={3} />);
    expect(await screen.findAllByRole('button', { name: 'Save' })).toHaveLength(5);
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Booking',
      'Booking rules',
      'Limits and buffers',
      'Check-in',
      'Bookable hours',
    ]);
  });

  it('shows no headings in the fallback form to users who do not manage the resource', async () => {
    mockFetch({
      'GET /resources/3/settings': () => ({ status: 403, body: { code: 'FORBIDDEN', message: 'no' } }),
    });
    renderWithProviders(<ResourceSettingsForm resourceId={3} />);
    await waitFor(() =>
      expect(document.querySelector('[data-cy="reservations-settings-loading"]')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });
});

describe('changedFields', () => {
  const server = toValues(settings as never);

  it('lists only the fields whose value differs', () => {
    const values = { ...server, approvalRequired: true };
    expect(changedFields(values, server, ['enabled', 'approvalRequired', 'whoCanBook'])).toEqual(['approvalRequired']);
  });

  it('does not count a weekday without ranges as a change of the bookable hours', () => {
    expect(changedFields({ ...server, bookableHours: { mon: [] } }, server, ['bookableHours'])).toEqual([]);
    expect(
      changedFields({ ...server, bookableHours: { mon: [{ start: '09:00', end: '17:00' }] } }, server, [
        'bookableHours',
      ]),
    ).toEqual(['bookableHours']);
  });
});
