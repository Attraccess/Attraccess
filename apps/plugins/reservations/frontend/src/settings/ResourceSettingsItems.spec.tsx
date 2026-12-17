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
    expect(put?.body).toMatchObject({ enabled: false, cancelFutureBookings: true });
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
    expect(screen.queryByRole('switch', { name: /Require check-in/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Check-in grace/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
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

  it('saves an item with only its own fields, merged onto the latest settings of the server', async () => {
    const user = userEvent.setup();
    const reads = [settings, { ...settings, maxDurationMinutes: 120 }];
    const calls = mockFetch({
      'GET /resources/3/settings': () => ({ body: reads.length > 1 ? reads.shift() : reads[0] }),
      'PUT /resources/3/settings': { settings, cancelledBookings: 0 },
    });
    renderWithProviders(<LimitsSettingsItem resourceId={3} />);
    const input = await screen.findByRole('textbox', { name: /Buffer before/ });
    await user.clear(input);
    await user.type(input, '10');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
    // The limit comes from this item; the duration another item saved in the meantime is kept.
    expect(calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
      bufferBeforeMinutes: 10,
      maxDurationMinutes: 120,
    });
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

  it('shows every item in the fallback form with a Save button each', async () => {
    mockFetch({ 'GET /resources/3/settings': settings });
    renderWithProviders(<ResourceSettingsForm resourceId={3} />);
    expect(await screen.findAllByRole('button', { name: 'Save' })).toHaveLength(5);
  });
});
