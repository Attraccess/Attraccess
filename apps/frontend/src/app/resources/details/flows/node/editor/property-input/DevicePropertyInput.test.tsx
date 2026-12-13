import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevicePropertyInput } from './DevicePropertyInput';
import type { Property } from './index';

afterEach(cleanup);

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
const show = (provider?: string, deviceId?: string) =>
  render(
    <DevicePropertyInput
      schema={schema}
      provider={provider}
      deviceId={deviceId}
      onChange={onChange}
      isRequired
      tNodeTranslations={(key, options) => `${key}${options ? JSON.stringify(options) : ''}`}
    />,
  );
const trigger = () => screen.getByRole('button', { name: /Device/ });

describe('DevicePropertyInput', () => {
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
});
