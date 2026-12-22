import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DevicePictureDto } from '@attraccess/react-query-client';
import { PictureCard } from './PictureCard';

const calls = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), refresh: vi.fn(), error: vi.fn() }));
vi.mock('@attraccess/react-query-client', () => ({
  useDevicesUploadPicture: () => ({ mutateAsync: calls.upload, isPending: false }),
  useDevicesRemovePicture: () => ({ mutateAsync: calls.remove, isPending: false }),
}));
vi.mock('../../../../api', () => ({ filenameToUrl: (url: string) => url }));
vi.mock('../../shared/useRefreshDevices', () => ({ useRefreshDevices: () => calls.refresh }));
vi.mock('../useDetailsTranslations', () => ({ useDetailsTranslations: () => ({ t: (key: string) => key }) }));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: calls.error }),
}));

type Source = DevicePictureDto['images'][number]['source'];
const show = (...sources: string[]) =>
  render(
    <PictureCard
      device={{ provider: 'mqtt', id: 'a' }}
      picture={{
        provider: 'mqtt',
        product: null,
        logo: null,
        pending: false,
        images: sources.map((source) => ({ source: source as Source, url: `/cdn/${source}.webp` })),
      }}
    />,
  );
const source = () => document.querySelector('[data-cy="device-picture-source"]');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('PictureCard', () => {
  it.each([
    [[], 'none'],
    [['product'], 'zigbee2mqtt'],
    [['logo'], 'logo'],
  ] as const)('says where the picture %j comes from and offers only an upload', (sources, key) => {
    show(...sources);
    expect(source()).toHaveTextContent(`picture.source.${key}`);
    expect(screen.getByRole('button', { name: 'picture.upload' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'picture.remove' })).toBeNull();
  });

  it('uploads the chosen file for this device', async () => {
    show();
    const file = new File(['x'], 'plug.png', { type: 'image/png' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    await vi.waitFor(() => expect(calls.refresh).toHaveBeenCalled());
    expect(calls.upload).toHaveBeenCalledWith({ path: { provider: 'mqtt', deviceId: 'a' }, body: { file } });
  });

  it.each([
    [413, 'picture.tooLarge'],
    [400, 'picture.unusable'],
    [502, 'The devices of this provider cannot be reached now.'],
  ])('says why an upload answered with %s failed', async (status, reason) => {
    calls.upload.mockRejectedValueOnce(
      Object.assign(new Error('failed'), {
        status,
        body: { message: 'The devices of this provider cannot be reached now.' },
      }),
    );
    show();
    const file = new File(['x'], 'plug.png', { type: 'image/png' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    await vi.waitFor(() =>
      expect(calls.error).toHaveBeenCalledWith({ title: 'picture.saveError', description: reason }),
    );
  });

  it('removes an own picture only after it was confirmed', async () => {
    show('upload', 'product');
    expect(source()).toHaveTextContent('picture.source.upload');
    await userEvent.click(screen.getByRole('button', { name: 'picture.remove' }));
    expect(calls.remove).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector('[data-cy="device-picture-remove-confirm"]') as HTMLElement);
    expect(calls.remove).toHaveBeenCalledWith({ path: { provider: 'mqtt', deviceId: 'a' } });
  });
});
