import { act, renderHook } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import usePluginState, { type PluginManifestWithPlugin } from '../../plugins/plugin.state';
import de from './de.json';
import en from './en.json';
import { useDeviceUis } from './useDeviceUis';

vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));

const plugin = (name: string, getDeviceUi?: () => unknown) =>
  ({
    name: `@attraccess/${name}`,
    plugin: { getPluginName: () => name, getDeviceUi },
  }) as unknown as PluginManifestWithPlugin;

const providersOf = () => renderHook(() => useDeviceUis()).result.current.map(({ ui }) => ui.provider);

beforeEach(() => usePluginState.setState({ plugins: [], isInitialized: true }));
afterEach(() => act(() => useTranslationState.getState().setLanguage('en')));

it('lists the kinds of Attraccess itself first, then each plugin once', () => {
  usePluginState.setState({
    plugins: [
      plugin('matter', () => ({ provider: 'matter', providerName: 'Matter' })),
      plugin('no-devices'),
      plugin('matter-again', () => ({ provider: 'matter', providerName: 'Matter 2' })),
    ],
  });
  const entries = renderHook(() => useDeviceUis()).result.current;

  expect(entries.map(({ ui }) => ui.provider)).toEqual(['http', 'mqtt', 'companion', 'matter']);
  expect(entries[0]).toMatchObject({ pluginName: null, manifestName: null });
  expect(entries[3]).toMatchObject({ pluginName: 'matter', manifestName: '@attraccess/matter' });
});

it('never lets a plugin take the place of a kind of Attraccess itself', () => {
  usePluginState.setState({ plugins: [plugin('impostor', () => ({ provider: 'http', providerName: 'Fake' }))] });

  const entries = renderHook(() => useDeviceUis()).result.current;
  expect(entries.map(({ ui }) => ui.provider)).toEqual(['http', 'mqtt', 'companion']);
  expect(entries[0].ui.providerName).toBe(en.http.name);
});

it('skips a plugin whose getDeviceUi throws and keeps the others', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  usePluginState.setState({
    plugins: [
      plugin('broken', () => {
        throw new Error('boom');
      }),
      plugin('shelly', () => ({ provider: 'shelly', providerName: 'Shelly' })),
    ],
  });

  expect(providersOf()).toEqual(['http', 'mqtt', 'companion', 'shelly']);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('"broken"'), expect.any(Error));
  error.mockRestore();
});

it('names the kinds of Attraccess itself in the active language', () => {
  act(() => useTranslationState.getState().setLanguage('de'));
  const [http, mqtt, companion] = renderHook(() => useDeviceUis()).result.current.map(({ ui }) => ui);

  expect(http.kinds?.[0]).toMatchObject({ name: de.http.name, description: de.http.description });
  expect(mqtt.kinds?.[0]).toMatchObject({ name: de.mqtt.name, description: de.mqtt.description });
  expect(companion.kinds?.[0]).toMatchObject({ name: de.companion.name, description: de.companion.description });
});

it('offers Companion PCs only to those who may download the app', () => {
  const companion = renderHook(() => useDeviceUis()).result.current.find(({ ui }) => ui.provider === 'companion');
  const isVisible = (...effectivePermissions: string[]) =>
    companion?.ui.kinds[0].isVisible?.({ authToken: '', user: {}, effectivePermissions } as never);

  expect(isVisible('resources.update', 'system.settings.manage')).toBe(true);
  expect(isVisible('resources.update')).toBe(false);
  expect(companion?.ui.kinds[0].isVisible?.(null)).toBe(false);
});

it('does not offer the MQTT device for a Zigbee search', () => {
  const [, mqtt] = renderHook(() => useDeviceUis()).result.current.map(({ ui }) => ui);

  expect(mqtt.kinds?.[0].keywords?.filter((word) => word.includes('zigbee'))).toEqual([]);
});
