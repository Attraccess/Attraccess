// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFlowsUsingDevice } from '../api';
import { DeleteDeviceMessage } from './DeleteDeviceMessage';

vi.mock('../api', () => ({ getFlowsUsingDevice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const show = (hardwareId: string | null = 'A0B1C2D3E4F5') =>
  render(<DeleteDeviceMessage hardwareId={hardwareId} text="Remove it?" />);

describe('DeleteDeviceMessage', () => {
  it('names the flows that use the device, with their resource', async () => {
    vi.mocked(getFlowsUsingDevice).mockResolvedValue([
      { id: 1, name: 'Laser on', resourceName: 'Laser' },
      { id: 2, name: 'Night off', resourceName: null },
    ]);
    show();

    expect(screen.getByText('Remove it?')).toBeInTheDocument();
    expect(screen.getByText(/^Checking which flows/)).toBeInTheDocument();
    expect((await screen.findAllByRole('listitem')).map((item) => item.textContent)).toEqual([
      'Laser on (Laser)',
      'Night off',
    ]);
    expect(getFlowsUsingDevice).toHaveBeenCalledWith('A0B1C2D3E4F5');
  });

  it('says so when no flow uses the device', async () => {
    vi.mocked(getFlowsUsingDevice).mockResolvedValue([]);
    show();

    expect(await screen.findByText('No flow uses this device.')).toBeInTheDocument();
  });

  it('says that the flows could not be checked', async () => {
    vi.mocked(getFlowsUsingDevice).mockRejectedValue(new Error('offline'));
    show();

    expect(await screen.findByText('The flows could not be checked')).toBeInTheDocument();
  });

  it('asks for no flows without a hardware ID, which flows need to use a device', () => {
    show(null);

    expect(screen.getByText('Remove it?')).toBeInTheDocument();
    expect(getFlowsUsingDevice).not.toHaveBeenCalled();
  });
});
