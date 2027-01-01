import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../../../hooks/useAuth';
import { SsoSection } from './index';

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (k: string) => k.split('.').pop() ?? k }),
  }))()),
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  Navigate: ({ to }: { to: string }) => <div data-testid={`redirect-${to}`} />,
}));
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: vi.fn() }));
const settings = vi.hoisted(() => ({ canManage: false }));
vi.mock('../../../../components/licenseRefusal/useCanManageSettings', () => ({
  useCanManageSettings: () => settings.canManage,
}));
vi.mock('../../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({ refusal }: { refusal: { code: string; modules: string[] } }) => (
    <div data-testid="not-licensed">
      {refusal.code} {refusal.modules.join()}
    </div>
  ),
}));
vi.mock('../../../sso/providers/SSOProvidersList', () => ({
  SSOProvidersList: () => <div data-testid="providers-list" />,
}));

function mockLicense(modules: string[] | undefined, disabledModules: string[] = []) {
  vi.mocked(useGetLicenseInformation).mockReturnValue({
    data: modules !== undefined ? { valid: true, modules, disabledModules } : undefined,
    isPending: modules === undefined,
  } as ReturnType<typeof useGetLicenseInformation>);
}

function mockAuth(canManage: boolean) {
  vi.mocked(useAuth).mockReturnValue({
    hasPermission: (p: string) => (p === 'system.sso.manage' ? canManage : false),
  } as ReturnType<typeof useAuth>);
}

// Ported from the standalone SSOProvidersPage's test when that page was removed (ATT-866). The gates
// are the same two; only the unlicensed branch differs — a section explains itself in the rail (with
// the shared not-licensed state) rather than rendering nothing, which would read as a broken page.
describe('SsoSection gates', () => {
  it('explains itself instead of listing providers when sso is absent from the license', () => {
    mockAuth(true);
    mockLicense([]);
    render(<SsoSection />);
    expect(screen.getByTestId('not-licensed')).toHaveTextContent('LICENSE_MODULE_MISSING sso');
    expect(screen.getByText('title')).toBeInTheDocument();
    expect(screen.queryByTestId('providers-list')).not.toBeInTheDocument();
  });

  it('renders the provider list when sso is present', () => {
    mockAuth(true);
    mockLicense(['sso']);
    render(<SsoSection />);
    expect(screen.getByTestId('providers-list')).toBeInTheDocument();
  });

  it('lists no providers while the license is still loading', () => {
    mockAuth(true);
    mockLicense(undefined);
    render(<SsoSection />);
    expect(screen.queryByTestId('providers-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('not-licensed')).not.toBeInTheDocument();
    expect(screen.queryByText('title')).not.toBeInTheDocument();
  });

  it('explains a switched-off module to those who may switch it on', () => {
    mockAuth(true);
    mockLicense([], ['sso']);
    settings.canManage = true;
    render(<SsoSection />);
    expect(screen.getByTestId('not-licensed')).toHaveTextContent('LICENSE_MODULE_DISABLED sso');
  });

  it('does not exist for everyone else while the module is switched off', () => {
    mockAuth(true);
    mockLicense([], ['sso']);
    settings.canManage = false;
    render(<SsoSection />);
    expect(document.querySelector('[data-cy="not-found"]')).toBeInTheDocument();
    expect(screen.queryByTestId('not-licensed')).not.toBeInTheDocument();
    expect(screen.queryByTestId('providers-list')).not.toBeInTheDocument();
  });

  it('redirects when the user lacks system.sso.manage', () => {
    mockAuth(false);
    mockLicense(['sso']);
    render(<SsoSection />);
    expect(screen.getByTestId('redirect-/')).toBeInTheDocument();
  });
});
