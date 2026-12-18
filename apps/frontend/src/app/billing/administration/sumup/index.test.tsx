import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SumUpPage } from './index';
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));

const license = vi.hoisted(() => ({ modules: ['billing'] }));

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () => ({ data: { valid: true, modules: license.modules }, isPending: false }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key }),
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock('./configuration', () => ({ SumUpConfigurationCard: () => <div data-testid="configuration" /> }));
vi.mock('./readers', () => ({ SumUpReadersCard: () => <div data-testid="readers" /> }));
vi.mock('../../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({ refusal, title }: { refusal: { code: string; modules: string[] }; title?: string }) => (
    <div data-testid="not-licensed">
      {title}: {refusal.code} {refusal.modules.join()}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  license.modules = ['billing'];
});

it('shows the SumUp configuration and readers with billing licensed', () => {
  render(<SumUpPage />);
  expect(screen.getByTestId('configuration')).toBeInTheDocument();
  expect(screen.getByTestId('readers')).toBeInTheDocument();
});

it('explains a missing billing module and mounts neither card, so no SumUp reader is polled', () => {
  license.modules = [];
  render(<SumUpPage />);
  expect(screen.getByTestId('not-licensed')).toHaveTextContent('title: LICENSE_MODULE_MISSING billing');
  expect(screen.queryByTestId('configuration')).toBeNull();
  expect(screen.queryByTestId('readers')).toBeNull();
});
