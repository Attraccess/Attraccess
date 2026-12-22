import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevicePropertyInput } from './DevicePropertyInput';
import type { Property } from './index';

afterEach(() => {
  cleanup();
  act(() => useTranslationState.getState().setLanguage('en'));
});

const device = (provider: string, providerName: string, deviceId: string, title: string, model: string | null) => ({
  provider,
  providerName,
  deviceId,
  title,
  type: 'plug',
  model,
});
const schema: Property<unknown> = {
  type: 'string',
  controlKind: 'device',
  title: 'Device',
  devices: [
    device('shelly', 'Shelly', '1', 'Lamp', 'Plus 1PM'),
    device('matter', 'Matter', '1', 'Fan', null),
    device('matter', 'Matter', '2', 'Blind', 'Roller'),
  ],
};
const onChange = vi.fn();
const show = (provider?: string, deviceId?: string, isDisabled?: boolean) =>
  render(
    <DevicePropertyInput
      schema={schema}
      provider={provider}
      deviceId={deviceId}
      onChange={onChange}
      isDisabled={isDisabled}
      isRequired
      tNodeTranslations={(key, options) => `${key}${options ? JSON.stringify(options) : ''}`}
    />,
  );
const trigger = () => screen.getByRole('button', { name: /Device/ });

describe('DevicePropertyInput', () => {
  it('shows the device but lets nobody change it in view-only mode', async () => {
    onChange.mockClear();
    const user = userEvent.setup();
    show('matter', '1', true);
    expect(trigger()).toHaveAccessibleName('Fan · Matter Device');
    expect(trigger()).toBeDisabled();
    await user.click(trigger());
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('names the chosen device with its provider', () => {
    show('matter', '1');
    expect(trigger()).toHaveAccessibleName('Fan · Matter Device');
  });

  it('still names a device that is not in the list now', () => {
    show('wago', 'door');
    expect(trigger()).toHaveAccessibleName(/"deviceId":"door".* · wago/);
  });

  it('groups the devices by provider, finds them by model and sets provider and device', async () => {
    const user = userEvent.setup();
    show();
    await user.click(trigger());
    const groups = within(screen.getByRole('listbox')).getAllByRole('group');
    expect(groups.map((group) => within(group).getAllByRole('option').length)).toEqual([2, 1]);

    await user.type(screen.getByRole('searchbox'), '1PM');
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Plus 1PM');
    await user.click(options[0]);
    expect(onChange).toHaveBeenCalledWith({ provider: 'shelly', deviceId: '1' });
  });

  it('names HTTP and MQTT devices in the language of the page', async () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    const user = userEvent.setup();
    render(
      <DevicePropertyInput
        schema={{
          ...schema,
          devices: [device('http', 'HTTP device', 'h', 'Box', null), device('mqtt', 'MQTT device', 'm', 'Plug', null)],
        }}
        provider="mqtt"
        deviceId="m"
        onChange={onChange}
        isRequired
        tNodeTranslations={(key) => key}
      />,
    );
    expect(trigger()).toHaveAccessibleName(/Plug · MQTT-Gerät/);
    await user.click(trigger());
    const groups = within(screen.getByRole('listbox')).getAllByRole('group');
    expect(groups.map((group) => within(group).getByRole('presentation').textContent)).toEqual([
      'HTTP-Gerät',
      'MQTT-Gerät',
    ]);
  });

  it('names a missing HTTP device by its translated provider', () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    show('http', 'gone');
    expect(trigger()).toHaveAccessibleName(/"deviceId":"gone".* · HTTP-Gerät/);
  });
});
