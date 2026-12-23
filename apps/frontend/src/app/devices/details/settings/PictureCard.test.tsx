import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DevicePictureDto } from '@attraccess/react-query-client';
import { PictureCard } from './PictureCard';

const calls = vi.hoisted(() => ({
  upload: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
  error: vi.fn(),
  fetched: undefined as object | undefined,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useDevicesUploadPicture: () => ({ mutateAsync: calls.upload, isPending: false }),
  useDevicesGetPicture: () => ({ data: calls.fetched }),
  useDevicesRemovePicture: () => ({ mutateAsync: calls.remove, isPending: false }),
}));
vi.mock('../../../../api', () => ({ filenameToUrl: (url: string) => url }));
vi.mock('../../shared/useRefreshDevices', () => ({ useRefreshDevices: () => calls.refresh }));
vi.mock('../useDetailsTranslations', () => ({ useDetailsTranslations: () => ({ t: (key: string) => key }) }));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: calls.error }),
}));

type Source = DevicePictureDto['images'][number]['source'];
const pictureOf = (sources: readonly string[], pending = false): DevicePictureDto => ({
  provider: 'acme',
  product: null,
  logo: null,
  pending,
  images: sources.map((source) => ({ source: source as Source, url: `/cdn/${source}.webp` })),
});
const card = (picture: DevicePictureDto) => <PictureCard device={{ provider: 'acme', id: 'a' }} picture={picture} />;
const show = (...sources: string[]) => render(card(pictureOf(sources)));
const source = () => document.querySelector('[data-cy="device-picture-source"]');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  calls.fetched = undefined;
});

describe('PictureCard', () => {
  it.each([
    [[], 'none'],
    [['product'], 'product'],
    [['logo'], 'logo'],
  ] as const)('says where the picture %j comes from and offers only an upload', (sources, key) => {
    show(...sources);
    expect(source()).toHaveTextContent(`picture.source.${key}`);
    expect(screen.getByRole('button', { name: 'picture.upload' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'picture.remove' })).toBeNull();
  });

  it('shows a picture that is being fetched as soon as it is there', () => {
    const { rerender } = render(card(pictureOf([], true)));
    expect(source()).toHaveTextContent('picture.source.pending');
    calls.fetched = pictureOf(['product']);
    rerender(card(pictureOf([], true)));
    expect(source()).toHaveTextContent('picture.source.product');
    expect(document.querySelector('img')).toHaveAttribute('src', '/cdn/product.webp');
  });

  it('does not send a file that is too large', () => {
    show();
    const file = new File(['x'], 'plug.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    expect(calls.upload).not.toHaveBeenCalled();
    expect(calls.error).toHaveBeenCalledWith({ title: 'picture.saveError', description: 'picture.tooLarge' });
  });

  it('uploads the chosen file for this device', async () => {
    show();
    const file = new File(['x'], 'plug.png', { type: 'image/png' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    await vi.waitFor(() => expect(calls.refresh).toHaveBeenCalled());
    expect(calls.upload).toHaveBeenCalledWith({ path: { provider: 'acme', deviceId: 'a' }, body: { file } });
  });

  it.each([
    [413, 'picture.tooLarge'],
    [400, 'picture.unusable'],
    [403, 'picture.forbidden'],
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

  it('removes an own picture only after it was confirmed, and keeps the focus in the card', async () => {
    const { rerender } = show('upload', 'product');
    expect(source()).toHaveTextContent('picture.source.upload');
    await userEvent.click(screen.getByRole('button', { name: 'picture.remove' }));
    expect(calls.remove).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector('[data-cy="device-picture-remove-confirm"]') as HTMLElement);
    expect(calls.remove).toHaveBeenCalledWith({ path: { provider: 'acme', deviceId: 'a' } });
    rerender(card(pictureOf(['product'])));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'picture.upload' })).toHaveFocus());
  });

  it('leaves the focus alone when the own picture was removed elsewhere', () => {
    const { rerender } = show('upload');
    rerender(card(pictureOf([])));
    expect(document.body).toHaveFocus();
  });
});
