import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevicePropertyInput } from './DevicePropertyInput';
import type { Property } from './index';

vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetPicture: () => ({ data: undefined }),
}));

afterEach(() => {
  cleanup();
  act(() => useTranslationState.getState().setLanguage('en'));
});

const device = (provider: string, providerName: string, deviceId: string, title: string) => ({
  provider,
  providerName,
  deviceId,
  title,
});
const schema: Property<unknown> = {
  type: 'string',
  controlKind: 'device',
  title: 'Device',
  devices: [
    device('shelly', 'Shelly', '1', 'Lamp'),
    device('matter', 'Matter', '1', 'Fan'),
    device('matter', 'Matter', '2', 'Blind'),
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
  it('says what kind of device it is, in the language of the page', async () => {
    const kind = { en: 'Blower', de: 'Gebläse' };
    const fan = schema.devices?.[1] as object;
    Object.assign(fan, { kind });
    act(() => useTranslationState.getState().setLanguage('de'));
    show('matter', '1');
    expect(trigger()).toHaveAccessibleName(/Fan · Matter\s· Gebläse/);
    await userEvent.click(trigger());
    expect(within(screen.getByRole('option', { name: /Fan/ })).getByText('Gebläse')).toBeInTheDocument();
    Object.assign(fan, { kind: undefined });
  });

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

  it('groups the devices by provider, finds them by name and sets provider and device', async () => {
    const user = userEvent.setup();
    show();
    await user.click(trigger());
    const groups = within(screen.getByRole('listbox')).getAllByRole('group');
    expect(groups.map((group) => within(group).getAllByRole('option').length)).toEqual([2, 1]);

    await user.type(screen.getByRole('searchbox'), 'Lam');
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Lamp');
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
          devices: [device('http', 'HTTP device', 'h', 'Box'), device('mqtt', 'MQTT device', 'm', 'Plug')],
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
