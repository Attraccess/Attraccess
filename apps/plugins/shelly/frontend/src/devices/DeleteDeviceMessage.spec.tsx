// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeleteDeviceMessage } from './DeleteDeviceMessage';

const useDevicesGetFlows = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const show = (hardwareId: string | null = 'A0B1C2D3E4F5') =>
  render(<DeleteDeviceMessage hardwareId={hardwareId} text="Remove it?" />, { wrapper: MemoryRouter });

describe('DeleteDeviceMessage', () => {
  it('names the flows that use the device, with their resource', () => {
    const flows = [
      { id: 1, name: 'Laser on', enabled: true, stopped: false, resourceId: 5, resourceName: 'Laser' },
      { id: 2, name: 'Night off', enabled: true, stopped: false, resourceId: null, resourceName: null },
    ];
    useDevicesGetFlows.mockReturnValue({ data: { flows } });
    show();

    expect(screen.getByText('Remove it?')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Laser on (Laser)', 'Night off']);
    expect(useDevicesGetFlows.mock.lastCall?.[0]).toMatchObject({
      path: { provider: 'shelly', deviceId: 'A0B1C2D3E4F5' },
    });
  });

  it('says that the flows could not be checked', () => {
    useDevicesGetFlows.mockReturnValue({ isError: true });
    show();

    expect(screen.getByText('The flows could not be checked')).toBeInTheDocument();
  });

  it('asks for no flows without a hardware ID, which flows need to use a device', () => {
    show(null);

    expect(screen.getByText('Remove it?')).toBeInTheDocument();
    expect(useDevicesGetFlows).not.toHaveBeenCalled();
  });
});
