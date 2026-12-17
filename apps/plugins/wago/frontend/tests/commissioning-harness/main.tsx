import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import '@heroui/styles/css';
import '../../src/styles.css';
import { WagoAddController } from '../../src/devices/WagoAddController';
import { WagoConfigurationTab } from '../../src/devices/WagoConfigurationTab';

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const root = document.getElementById('root');
if (!root) throw new Error('Missing commissioning fixture mount');

// The production host mounts the add option and the Configuration tab inside its own pages; the fixture supplies
// the same router context, the add page and a device page with a heading and a way back.
function AddPage() {
  const navigate = useNavigate();
  return (
    <WagoAddController
      onAdded={(deviceId) => navigate(`/devices/wago/${deviceId}/configuration`)}
      onCancel={() => undefined}
    />
  );
}

function ConfigurationPage() {
  const navigate = useNavigate();
  const { deviceId } = useParams<{ deviceId: string }>();
  return (
    <main aria-label="Inputs & outputs">
      <h1>Inputs &amp; outputs</h1>
      <button type="button" onClick={() => navigate('/devices/new/wago/controller')}>
        WAGO controllers
      </button>
      <WagoConfigurationTab deviceId={deviceId ?? ''} />
    </main>
  );
}

createRoot(root).render(
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/devices/new/wago/controller']}>
      <Routes>
        <Route path="/devices/new/wago/controller" element={<AddPage />} />
        <Route path="/devices/wago/:deviceId/configuration" element={<ConfigurationPage />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
