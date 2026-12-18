import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { controller, createQueryClient, resetWagoApi, wagoApi as api } from './wagoController.test-fixture';
import { WagoAddController } from './WagoAddController';
import { WagoControllerSection } from './WagoControllerSection';
import { MqttSettingsForm } from './MqttSettingsForm';

vi.mock('../api/client', async () => ({
  ...(await import('./wagoController.test-fixture')).wagoApi,
  getSettings: vi.fn().mockResolvedValue({ defaultMqttServerId: null }),
  setSettings: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows: () => ({ data: { flows: [] } }) }));
vi.mock('../commissioning/CommissioningModal', () => ({ CommissioningModal: () => null }));
vi.mock('../diagnostics/diagnostics', () => ({ useWagoDiagnostics: () => ({ data: undefined }) }));

let client: QueryClient;
beforeEach(() => {
  useTranslationState.setState({ language: 'en' });
  client = createQueryClient();
  resetWagoApi();
  api.listControllers.mockResolvedValue([controller]);
  api.listCommissioningSessions.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  client.clear();
});

const Providers = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

/** The app layout owns the page's one <main>; the plugin's parts are rendered inside it. */
const landmarks = (container: HTMLElement) => container.querySelectorAll('main, [role="main"]').length;

it('renders the add step, the controller section and the settings form without a <main> of their own', async () => {
  const { container } = render(
    <Providers>
      <WagoAddController onAdded={vi.fn()} onCancel={vi.fn()} />
      <WagoControllerSection deviceId={String(controller.id)} />
      <MqttSettingsForm />
    </Providers>,
  );
  await waitFor(() => expect(screen.getByText('Default MQTT server')).toBeTruthy());
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
  expect(landmarks(container)).toBe(0);
});

it('has no <main> in any of the plugin UI source files, including the Configuration and History tabs', () => {
  const offenders: string[] = [];
  let scanned = 0;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$|test-fixture/.test(entry.name)) {
        scanned += 1;
        if (/<main[\s/>]|role=\{?["'`]main["'`]|createElement\(["'`]main["'`]/.test(readFileSync(path, 'utf8')))
          offenders.push(path);
      }
    }
  };
  walk(join(import.meta.dirname, '..'));
  // Proves the walk found the plugin sources: an empty walk would pass without checking anything.
  expect(scanned).toBeGreaterThan(100);
  expect(offenders).toEqual([]);
});
