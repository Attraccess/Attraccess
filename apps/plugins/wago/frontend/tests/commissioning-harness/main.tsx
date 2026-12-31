import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import '@heroui/styles/css';
import '../../src/styles.css';
import { SetupPage } from '../../src/setup/SetupPage';
import { queryKeys } from '../../src/api/queries';

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
// The fixture has no host live stream; a poll of the setup queries stands in for it.
client.setQueryDefaults(queryKeys.setups, { refetchInterval: 1_000 });
client.setQueryDefaults(['wago', 'setup'], { refetchInterval: 1_000 });
const root = document.getElementById('root');
if (!root) throw new Error('Missing commissioning fixture mount');

// `?lang=de&theme=dark` as the host would set them.
const preferences = new URLSearchParams(window.location.search);
useTranslationState.getState().setLanguage(preferences.get('lang') === 'de' ? 'de' : 'en');
if (preferences.get('theme') === 'dark') document.documentElement.classList.add('dark');

// The production host mounts the add page and the device pages; the fixture supplies the same router context.
function AddPage() {
  const navigate = useNavigate();
  return (
    <main className="wg:mx-auto wg:max-w-3xl wg:p-4">
      <SetupPage onAdded={(deviceId) => navigate(`/devices/wago/${deviceId}`)} onCancel={() => navigate('/devices')} />
    </main>
  );
}

function DevicePage() {
  const { deviceId, tab } = useParams<{ deviceId: string; tab?: string }>();
  return (
    <main>
      <h1>
        Device {deviceId} {tab ?? 'overview'}
      </h1>
    </main>
  );
}

createRoot(root).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Routes>
        <Route path="/devices/wago/:deviceId/:tab?" element={<DevicePage />} />
        <Route path="*" element={<AddPage />} />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>,
);
