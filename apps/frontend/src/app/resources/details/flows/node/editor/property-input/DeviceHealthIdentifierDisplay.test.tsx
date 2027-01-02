import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PropertyInput } from './index';
import { parseDeviceHealthIdentifier } from './deviceHealthIdentifier';

const LOADED = {
  providers: [{ key: 'shelly', name: 'Shelly', ready: true }],
  devices: [{ provider: 'shelly', providerName: 'Shelly', id: 'plug-1', name: 'Laser plug' }],
};
const devices = vi.hoisted(() => ({ data: undefined as unknown, isError: false }));
vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
  useDevicesGetAll: () => ({ data: devices.data, isError: devices.isError }),
}));
beforeEach(() => {
  devices.data = LOADED;
  devices.isError = false;
});
afterEach(() => {
  cleanup();
  act(() => useTranslationState.getState().setLanguage('en'));
});

const HELP = 'Keeps several states of the same resource apart.';

function show(value: unknown, nodeType = 'output.resource.health.set') {
  const helpKey = `nodes.${nodeType}.config.identifier.helpText`;
  render(
    <PropertyInput
      nodeType={nodeType}
      name="identifier"
      schema={{ type: 'string', title: 'Name of this check', allowsTemplate: true, advanced: true }}
      value={value}
      onChange={() => undefined}
      tNodeTranslations={(key) => (key === helpKey ? HELP : key)}
      tNodeExists={(key) => key === helpKey}
      isRequired={false}
    />,
  );
}

describe('check name set by a device', () => {
  it('shows the device and its provider instead of the stored text', () => {
    show('device:shelly:plug-1');
    expect(screen.getByRole('textbox', { name: 'Name of this check' })).toHaveValue('Laser plug (Shelly)');
    expect(screen.getByRole('textbox')).toHaveAttribute('readonly');
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(`${HELP} Set from the device "Laser plug".`);
  });

  it('says so in German', () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    show('device:shelly:plug-1');
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(`${HELP} Gesetzt aus dem Gerät „Laser plug“.`);
  });

  it('names a device that is not there an unknown one', () => {
    show('device:shelly:gone');
    expect(screen.getByRole('textbox')).toHaveValue('Unknown device (Shelly)');
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(`${HELP} Set from a device that no longer exists.`);
    expect(screen.getByRole('textbox')).not.toHaveAccessibleDescription(/gone/);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByRole('textbox')).toHaveValue('Unbekanntes Gerät (Shelly)');
  });

  it('says the device is loading instead of showing its ID while the devices load', () => {
    devices.data = undefined;
    show('device:shelly:plug-1');
    expect(screen.getByRole('textbox')).toHaveValue('Loading the device…');
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(`${HELP} Set from a device.`);
    expect(screen.getByRole('textbox')).not.toHaveAccessibleDescription(/plug-1/);
  });

  it('names the device an unknown one when the devices cannot be loaded', () => {
    devices.data = undefined;
    devices.isError = true;
    show('device:shelly:plug-1');
    // Without the providers only the provider's key is known.
    expect(screen.getByRole('textbox')).toHaveValue('Unknown device (shelly)');
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(
      `${HELP} Set from a device that cannot be loaded right now.`,
    );
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByRole('textbox')).toHaveValue('Unbekanntes Gerät (shelly)');
  });

  it('leaves names typed by hand, and other nodes, as they are', () => {
    show('door sensor');
    expect(screen.getByRole('textbox')).toHaveValue('door sensor');
    expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly');
    cleanup();
    show('device:shelly:plug-1', 'output.resource.health.heartbeat');
    expect(screen.getByRole('textbox')).toHaveValue('device:shelly:plug-1');
  });

  it('reads the provider and the device from the stored text', () => {
    expect(parseDeviceHealthIdentifier('device:matter:1:2')).toEqual({ provider: 'matter', deviceId: '1:2' });
    expect(parseDeviceHealthIdentifier('device:x')).toBeNull();
    expect(parseDeviceHealthIdentifier(4)).toBeNull();
  });
});
