import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { client, type DevicePictureDto } from '@attraccess/react-query-client';
import { AwaitedDeviceThumbnail } from './AwaitedDeviceThumbnail';

vi.mock('../../../api', () => ({ filenameToUrl: (url: string) => url }));

const pending: DevicePictureDto = { provider: 'mqtt', product: 'ZNCZ02LM', logo: null, pending: true, images: [] };
const fetched: DevicePictureDto = {
  ...pending,
  pending: false,
  images: [{ source: 'product' as DevicePictureDto['images'][number]['source'], url: '/cdn/product.webp' }],
};
const get = vi.fn<typeof fetch>();
client.setConfig({ baseUrl: 'http://attraccess', fetch: get });
const answer = (what: () => Promise<DevicePictureDto>) =>
  get.mockImplementation(async () => Response.json(await what()));

const show = (...pictures: DevicePictureDto[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {pictures.map((picture, index) => (
        <AwaitedDeviceThumbnail key={index} picture={picture} />
      ))}
    </QueryClientProvider>,
  );
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1_000));
const shown = () => [...document.querySelectorAll('img')].map((image) => image.getAttribute('src'));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  get.mockReset();
  vi.useRealTimers();
});

it('asks until the picture is there, once for all devices of the product', async () => {
  answer(async () => pending);
  show(pending, pending);
  await pass(1);
  expect(shown()).toEqual([]);
  expect(get).toHaveBeenCalledTimes(1);
  answer(async () => fetched);
  await pass(2);
  expect(shown()).toEqual(['/cdn/product.webp', '/cdn/product.webp']);
  await pass(120);
  expect(get).toHaveBeenCalledTimes(2);
});

it.each([
  ['the picture does not come', async () => pending],
  ['the requests fail', async () => Promise.reject(new Error('offline'))],
])('asks less and less often while %s', async (_name, what) => {
  answer(what);
  show(pending);
  await pass(60);
  const first = get.mock.calls.length;
  expect(first).toBeLessThan(12);
  await pass(60);
  expect(get.mock.calls.length - first).toBeLessThanOrEqual(4);
  expect(get.mock.calls.length).toBeGreaterThan(first);
  await pass(20 * 60);
  const last = get.mock.calls.length;
  await pass(20 * 60);
  expect(get).toHaveBeenCalledTimes(last);
});

it('asks nothing for a picture that is there', async () => {
  show(fetched);
  await pass(60);
  expect(shown()).toEqual(['/cdn/product.webp']);
  expect(get).not.toHaveBeenCalled();
});
