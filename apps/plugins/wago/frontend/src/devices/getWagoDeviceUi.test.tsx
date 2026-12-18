import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ADMIN_SETTINGS_SLOT } from '@attraccess/plugins-frontend-sdk';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WagoPlugin from '../plugin';
import { getWagoDeviceUi } from './getWagoDeviceUi';

vi.mock('./WagoAddController', () => ({ WagoAddController: () => <p>add controller</p> }));
vi.mock('./WagoControllerSection', () => ({ WagoControllerSection: () => <p>controller section</p> }));
vi.mock('./WagoConfigurationTab', () => ({ WagoConfigurationTab: () => <p>configuration tab</p> }));
vi.mock('../front-panel/ControllerHistory', () => ({ ControllerHistory: () => <p>history tab</p> }));
vi.mock('./MqttSettingsForm', () => ({ MqttSettingsForm: () => <p>mqtt settings</p> }));

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(cleanup);

it('offers the controller to the add picker, its settings card and the Configuration and History tabs', () => {
  const ui = getWagoDeviceUi();
  expect(ui.provider).toBe('wago');
  expect(ui.providerName).toBe('WAGO');
  expect(ui.kinds.map(({ provider, name, description }) => [provider, name, description])).toEqual([
    ['wago', 'WAGO CC100 controller', 'Claim and commission a controller'],
  ]);
  expect(ui.sections?.map(({ key }) => key)).toEqual(['controller']);
  expect(ui.tabs?.map(({ key, title }) => [key, title])).toEqual([
    ['configuration', 'Configuration'],
    ['history', 'History'],
  ]);
});

it('speaks the language of the app', () => {
  useTranslationState.setState({ language: 'de' });
  const ui = getWagoDeviceUi();
  expect(ui.tabs?.map(({ title }) => title)).toEqual(['Konfiguration', 'Verlauf']);
  expect(ui.kinds[0].name).toBe('WAGO-CC100-Controller');
  expect(ui.kinds[0].description).toBe('Controller übernehmen und in Betrieb nehmen');
});

it('puts the plugin-wide MQTT setting into the WAGO section of the system settings', () => {
  const [contribution] = new WagoPlugin().getSlotContributions();
  expect(contribution.slotId).toBe(ADMIN_SETTINGS_SLOT);
  expect(contribution.title).toBe('WAGO');
  render(<>{contribution.render({})}</>);
  expect(screen.getByText('mqtt settings')).toBeTruthy();
});

it('has no sidebar item of its own and sends the old URLs to the device pages', () => {
  const plugin = new WagoPlugin();
  expect('getSidebarItems' in plugin).toBe(false);
  const routes = plugin.getRoutes();
  const target = (path: string, url: string) =>
    render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path={routes.find((route) => route.path === path)?.path}
            element={routes.find((route) => route.path === path)?.element}
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
  target('/wago', '/wago');
  expect(screen.getByTestId('location').textContent).toBe('/devices?provider=wago');
  cleanup();
  target('/wago/controllers/:controllerId/configuration', '/wago/controllers/7/configuration');
  expect(screen.getByTestId('location').textContent).toBe('/devices/wago/7/configuration');
  cleanup();
  target('/wago/controllers/:controllerId/configuration/history', '/wago/controllers/7/configuration/history');
  expect(screen.getByTestId('location').textContent).toBe('/devices/wago/7/history');
});
