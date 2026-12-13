import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperatingDurationCard } from './OperatingDurationCard';

const useOperatingDuration = vi.fn();
const canView = vi.fn();
const canConfigure = vi.fn();
const getDataQuality = vi.fn();
vi.mock('../../operatingDuration', () => ({
  useOperatingDuration: (...args: unknown[]) => useOperatingDuration(...args),
  useCanViewOperatingDuration: () => canView(),
}));
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => canConfigure() }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceOperatingDiagnosticsGetDataQuality: (...args: unknown[]) => getDataQuality(...args),
}));

describe('OperatingDurationCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canView.mockReturnValue(true);
    canConfigure.mockReturnValue(true);
    getDataQuality.mockReturnValue({ data: { trackingConfigured: false } });
    useOperatingDuration.mockReturnValue({
      data: {
        sessionDurationMs: 0,
        personDurationMs: 0,
        operatingDurationMs: null,
        unattributedOperatingDurationMs: null,
        operatingDataAvailable: false,
        isOperating: false,
        isProvisional: false,
      },
      isLoading: false,
    });
  });

  it('says nothing about tracking that is not set up, as it is optional, and keeps a real zero session duration', () => {
    render(<OperatingDurationCard resourceId={11} />);
    expect(screen.queryByText(/Configure operating and idle signals in Flows/)).not.toBeInTheDocument();
    expect(screen.queryByText('Tracking not configured')).not.toBeInTheDocument();
    expect(useOperatingDuration).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
    // machine hours with a session and person hours
    expect(screen.getAllByText('0:00:00')).toHaveLength(2);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('distinguishes configured signals awaiting their first interval from missing setup', () => {
    getDataQuality.mockReturnValue({ data: { trackingConfigured: true } });
    render(<OperatingDurationCard resourceId={11} />);
    expect(screen.getByText('Waiting for operating signals')).toBeInTheDocument();
    expect(screen.getByText(/check that the signals reach these actions/)).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/resources/11/flows');
    expect(screen.queryByText('Tracking not configured')).not.toBeInTheDocument();
    expect(screen.getAllByText('Unavailable')).toHaveLength(2);
  });

  it('shows no notice to maintenance users without configuration permission', () => {
    canConfigure.mockReturnValue(false);
    // Cached administrative data must not expose a configuration-specific state.
    getDataQuality.mockReturnValue({ data: { trackingConfigured: false } });
    render(<OperatingDurationCard resourceId={11} />);
    expect(screen.queryByText('Operating data unavailable')).not.toBeInTheDocument();
    expect(screen.queryByText('Tracking not configured')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(getDataQuality).toHaveBeenCalledWith({ path: { resourceId: 11 } }, undefined, { enabled: false });
  });

  it('retains provisional live values and removes the missing data explanation', () => {
    useOperatingDuration.mockReturnValue({
      data: {
        sessionDurationMs: 60000,
        personDurationMs: 90000,
        operatingDurationMs: 30000,
        unattributedOperatingDurationMs: 0,
        operatingDataAvailable: true,
        isOperating: true,
        isProvisional: true,
      },
      isLoading: false,
    });
    render(<OperatingDurationCard resourceId={11} />);
    expect(screen.getByText('Live values are provisional.')).toBeInTheDocument();
    expect(getDataQuality).toHaveBeenCalledWith({ path: { resourceId: 11 } }, undefined, { enabled: false });
    expect(screen.getByText('0:00:30')).toBeInTheDocument();
    expect(screen.getByText('Machine hours with a session')).toBeInTheDocument();
    expect(screen.getByText('0:01:00')).toBeInTheDocument();
    expect(screen.getByText('Person hours')).toBeInTheDocument();
    expect(screen.getByText('0:01:30')).toBeInTheDocument();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
