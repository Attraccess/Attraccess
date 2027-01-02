import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MeterNameEditor } from './MeterNameEditor';
import { MetersCard } from './MetersCard';
import en from './en.json';

const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  meter: {
    id: 1,
    name: 'Heartbeats',
    creditsPerUnit: 0,
    lifetimeValue: '110' as string | null,
    latestObservedAt: null,
    session: { sessionId: 'retained' as string | null, meterName: 'Heartbeats', latestValue: '10' as string | null },
  },
}));

vi.mock('../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.has(permission) }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useListResourceMeters: () => ({ data: [state.meter] }),
  useCreateResourceMeter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateResourceMeter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  UseListResourceMetersKeyFn: () => ['meters'],
  UseGetResourceMeteringStatusKeyFn: () => ['status'],
  useArchiveResourceMeter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRestoreResourceMeter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteResourceMeter: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t: (key: keyof typeof en, params?: Record<string, string>) =>
      Object.entries(params ?? {}).reduce((out, [name, value]) => out.replaceAll(`{{${name}}}`, value), en[key]),
  }),
  useTranslationState: () => ({ language: 'en' }),
}));

describe('meter permissions', () => {
  beforeEach(() => {
    state.permissions = new Set();
    state.meter.name = 'Heartbeats';
    state.meter.lifetimeValue = '110';
    state.meter.session = { sessionId: 'retained', meterName: 'Heartbeats', latestValue: '10' };
  });

  it('shows lifetime and session readings to a regular user without management controls', () => {
    render(<MetersCard resourceId={7} />);
    expect(screen.getByText('Heartbeats')).toBeInTheDocument();
    expect(screen.getByText('110')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.create })).not.toBeInTheDocument();
  });

  it('leaves out the lifetime entry when the viewer may not see the total', () => {
    state.meter.lifetimeValue = null;
    render(<MetersCard resourceId={7} />);
    expect(screen.getByText('Heartbeats')).toBeInTheDocument();
    expect(screen.queryByText(en.lifetime)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/null|NaN/);
  });

  it('allows resource editors to create and rename meters without needing billing permission', () => {
    state.permissions.add('resources.update');
    render(<MetersCard resourceId={7} />);
    expect(screen.getByRole('button', { name: 'Actions for Heartbeats' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.create })).toBeInTheDocument();
  });

  it('distinguishes the captured session label from the current renamed meter', () => {
    state.meter.name = 'Renamed meter';
    render(<MetersCard resourceId={7} />);
    expect(screen.getByRole('heading', { name: 'Renamed meter' })).toBeInTheDocument();
    expect(screen.getByText('Current session: Heartbeats')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  it('shows unavailable session evidence for a skipped free meter after a rename', () => {
    state.meter.name = 'Renamed meter';
    state.meter.session.sessionId = null;
    state.meter.session.latestValue = null;
    render(<MetersCard resourceId={7} />);
    expect(screen.getByText('Current session: Heartbeats')).toBeInTheDocument();
    expect(screen.getByText('Reading unavailable')).toBeInTheDocument();
    expect(screen.queryByText(en.waiting)).not.toBeInTheDocument();
    expect(screen.queryByText(en.idle)).not.toBeInTheDocument();
  });

  it('hides the shared editor from billing-only managers even when rendered directly', () => {
    state.permissions.add('billing.manage');
    const { container } = render(<MeterNameEditor resourceId={7} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('removes an open editing form when resource editing permission is revoked', () => {
    state.permissions.add('resources.update');
    const { container, rerender } = render(<MeterNameEditor resourceId={7} />);
    fireEvent.click(screen.getByRole('button', { name: en.create }));
    expect(screen.getByRole('textbox', { name: en.name })).toBeInTheDocument();

    state.permissions.delete('resources.update');
    rerender(<MeterNameEditor resourceId={7} />);
    expect(container).toBeEmptyDOMElement();
  });
});
