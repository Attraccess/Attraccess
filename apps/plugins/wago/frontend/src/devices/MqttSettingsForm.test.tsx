import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MqttSettingsForm } from './MqttSettingsForm';

const state = vi.hoisted(() => ({
  settings: {
    data: { defaultMqttServerId: 7 as number | null },
    isPending: false,
    isError: false,
    error: null as Error | null,
  },
  servers: {
    data: [{ id: 7, name: 'Workshop broker', host: 'broker.example', port: 8883, useTls: true }],
    isPending: false,
    isError: false,
    error: null as Error | null,
  },
  mutation: {
    mutate: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    isError: false,
    isSuccess: false,
    error: null as Error | null,
  },
}));
vi.mock('../api/queries', () => ({
  useSettingsQuery: () => state.settings,
  useMqttServersQuery: () => state.servers,
  useUpdateSettingsMutation: () => state.mutation,
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.settings.data = { defaultMqttServerId: 7 };
  state.settings.isPending = false;
  state.settings.isError = false;
  state.servers.isError = false;
  state.mutation.isError = false;
  state.mutation.isSuccess = false;
});
afterEach(cleanup);
it('saves the selected broker', async () => {
  render(<MqttSettingsForm />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Default MQTT server/ }).textContent).toContain('Workshop broker'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  expect(state.mutation.mutate).toHaveBeenCalledWith(7);
});
it('confirms a saved setting', async () => {
  state.mutation.isSuccess = true;
  render(<MqttSettingsForm />);
  expect(await screen.findByText('Settings saved.')).toBeTruthy();
});
it('disables saving until settings and server queries are available', async () => {
  state.settings.isPending = true;
  const { rerender } = render(<MqttSettingsForm />);
  expect((screen.getByRole('button', { name: 'Save settings' }) as HTMLButtonElement).disabled).toBe(true);
  state.settings.isPending = false;
  state.servers.isError = true;
  state.servers.error = new Error('Broker list unavailable');
  rerender(<MqttSettingsForm />);
  expect(await screen.findByText('Broker list unavailable')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Save settings' }) as HTMLButtonElement).disabled).toBe(true);
});
it('shows mutation errors', async () => {
  state.mutation.isError = true;
  state.mutation.error = new Error('Settings update rejected');
  render(<MqttSettingsForm />);
  expect(await screen.findByText('Settings update rejected')).toBeTruthy();
});
it('shows "No default server" when none is stored and saves a chosen server', async () => {
  state.settings.data = { defaultMqttServerId: null };
  render(<MqttSettingsForm />);
  const trigger = screen.getByRole('button', { name: /Default MQTT server/ });
  await waitFor(() => expect(trigger.textContent).toContain('No default server'));
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: /Workshop broker/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  expect(state.mutation.mutate).toHaveBeenCalledWith(7);
});
it('clears the default server and saves null', async () => {
  render(<MqttSettingsForm />);
  const trigger = screen.getByRole('button', { name: /Default MQTT server/ });
  await waitFor(() => expect(trigger.textContent).toContain('Workshop broker'));
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: 'No default server' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  expect(state.mutation.mutate).toHaveBeenCalledWith(null);
});
it('uses the HeroUI structure instead of custom spacing classes', () => {
  const { container } = render(<MqttSettingsForm />);
  expect(container.querySelector('fieldset')).not.toBeNull();
  for (const element of container.querySelectorAll('form, fieldset, [data-slot="select"], p'))
    expect(element.className).not.toMatch(/wg:/);
  expect(screen.getByText(/Choose the MQTT server that newly set up WAGO/)).toBeTruthy();
});
it('links the description to the server field for screen readers', () => {
  render(<MqttSettingsForm />);
  const description = screen.getByText(/Choose the MQTT server that newly set up WAGO/);
  const trigger = screen.getByRole('button', { name: /Default MQTT server/ });
  expect(description.id).not.toBe('');
  expect(trigger.getAttribute('aria-describedby')?.split(' ')).toContain(description.id);
});
it('asks for a server when the stored default no longer exists', async () => {
  state.settings.data = { defaultMqttServerId: 99 };
  render(<MqttSettingsForm />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Default MQTT server/ }).textContent).toContain('Select an MQTT server'),
  );
});
