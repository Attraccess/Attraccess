import '@testing-library/jest-dom/vitest';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DevicePictureDto } from '@attraccess/react-query-client';
import { DeviceThumbnail } from './DeviceThumbnail';

vi.mock('../../../api', () => ({ filenameToUrl: (url: string) => `http://attraccess${url}` }));

const picture = {
  provider: 'mqtt',
  product: 'ZNCZ02LM',
  logo: 'zigbee2mqtt',
  pending: false,
  images: [
    { source: 'product', url: '/cdn/product.webp' },
    { source: 'logo', url: '/cdn/logo.webp' },
  ],
} as DevicePictureDto;

const tile = () => document.querySelector('[data-cy="device-thumbnail"]') as HTMLElement;
const image = () => tile().querySelector('img');

describe('DeviceThumbnail', () => {
  it('shows the first picture, decoratively, and falls back when one does not load', () => {
    render(<DeviceThumbnail picture={picture} />);
    expect(image()).toHaveAttribute('src', 'http://attraccess/cdn/product.webp');
    expect(image()).toHaveAttribute('alt', '');

    fireEvent.error(image() as HTMLImageElement);
    expect(image()).toHaveAttribute('src', 'http://attraccess/cdn/logo.webp');

    fireEvent.error(image() as HTMLImageElement);
    expect(image()).toBeNull();
    expect(tile().querySelector('svg')).not.toBeNull();
  });

  it('shows the neutral icon without a picture', () => {
    render(<DeviceThumbnail />);
    expect(image()).toBeNull();
  });
});
