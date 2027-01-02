import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { SetupView } from '../../../shared/setup';
import type { WagoController } from '../api/client';
import { controller, wagoApi } from './wagoController.test-fixture';
import { WagoControllerSection } from './WagoControllerSection';

/** The Settings card of the controller, as the device page renders it. */
export async function mountCard(client: QueryClient, row: WagoController = controller, setups: SetupView[] = []) {
  wagoApi.listControllers.mockResolvedValue([row]);
  wagoApi.listSetups.mockResolvedValue(setups);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WagoControllerSection deviceId={String(row.id)} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Remove' });
  return view;
}
