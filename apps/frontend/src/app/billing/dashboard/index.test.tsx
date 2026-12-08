import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { describe, expect, it, vi } from 'vitest';
import { BillingDashboardPage } from './index';

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (k: string) => k.split('.').pop() ?? k }),
  }))()),
  ...(await (() => ({
    PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
  }))()),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => false }) }));
vi.mock('./topup', () => ({ BillingDashboardTopupCard: () => <div data-testid="topup" /> }));
vi.mock('./summary', () => ({ SummaryCard: () => <div data-testid="summary" /> }));
vi.mock('../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({ refusal, title }: { refusal: { code: string; modules: string[] }; title?: string }) => (
    <div data-testid="not-licensed">
      {title}: {refusal.code} {refusal.modules.join()}
    </div>
  ),
}));

function mockLicense(modules: string[] | undefined) {
  vi.mocked(useGetLicenseInformation).mockReturnValue({
    data: modules !== undefined ? { valid: true, modules } : undefined,
    isPending: modules === undefined,
  } as ReturnType<typeof useGetLicenseInformation>);
}

describe('BillingDashboardPage license gate', () => {
  it('explains a missing billing module instead of rendering its cards (ATT-1508)', () => {
    mockLicense([]);
    render(<BillingDashboardPage />);
    expect(screen.getByTestId('not-licensed')).toHaveTextContent('title: LICENSE_MODULE_MISSING billing');
    // The cards hold every billing query; none of them mounts.
    expect(screen.queryByTestId('topup')).toBeNull();
    expect(screen.queryByTestId('summary')).toBeNull();
  });

  it('renders page when billing module is present', () => {
    mockLicense(['billing']);
    render(<BillingDashboardPage />);
    expect(screen.getByRole('heading')).toBeInTheDocument();
    expect(screen.getByTestId('topup')).toBeInTheDocument();
  });

  it('renders nothing while the license is still loading', () => {
    mockLicense(undefined);
    const { container } = render(<BillingDashboardPage />);
    expect(container).toBeEmptyDOMElement();
  });
});
