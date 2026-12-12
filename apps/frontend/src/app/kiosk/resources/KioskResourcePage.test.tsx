import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { KioskResourcePage } from './KioskResourcePage';

vi.mock('../../resources/details/overview/components/TodayStrip', () => ({ TodayStrip: () => null }));
vi.mock('../../resources/details/ReleaseDeniedToaster', () => ({ ReleaseDeniedToaster: () => null }));
vi.mock('../../resources/details/layout/useCachedListResource', () => ({ useCachedListResource: () => undefined }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, isInitialized: true }) }));
vi.mock('../../../hooks/useIsDesktop', () => ({ useMediaQuery: () => false }));
vi.mock('../login/KioskLogin', () => ({ KioskLogin: () => null }));
vi.mock('../../../components/ResourceImage', () => ({ ResourceImage: () => null }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetOneResourceById: () => ({ data: { id: 3, name: 'Laser' }, isLoading: false }),
}));
vi.mock('../../resources/details/overview/model/useResourceViewer', () => ({
  useResourceViewer: () => ({ canUpdate: false, canManageMaintenance: false, isIntroducer: false }),
}));
vi.mock('../../resources/details/overview/model/useCoreSections', () => ({ useCoreSections: () => [] }));
vi.mock('../../resources/details/overview/components/ActionCard', () => ({ ActionCard: () => <div>Action card</div> }));
vi.mock('../../resources/details/overview/components/StatusChip', () => ({
  StatusChip: () => <span>Available</span>,
}));

afterEach(cleanup);

// The overview reads its sections from a provider; the resource page supplies it, so the kiosk has to as well.
it('shows the resource overview, not a blank page', () => {
  render(
    <MemoryRouter initialEntries={['/kiosk/resources/3']}>
      <Routes>
        <Route path="/kiosk/resources/:id" element={<KioskResourcePage />} />
      </Routes>
    </MemoryRouter>,
  );

  expect(screen.getByRole('heading', { name: 'Laser' })).toBeInTheDocument();
  expect(screen.getByText('Action card')).toBeInTheDocument();
  // The framed session card leaves out its chip, so the kiosk shows the status next to the name.
  expect(screen.getByText('Available')).toBeInTheDocument();
});
