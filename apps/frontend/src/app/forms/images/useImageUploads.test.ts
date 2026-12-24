import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@attraccess/react-query-client';
import { useImageUploads } from './useImageUploads';

const scale = vi.hoisted(() => vi.fn());
vi.mock('../../../components/imageUpload/imageProcessing', () => ({ processImageWithAutoScale: scale }));

const MB = 1024 * 1024;
const file = (type: string, size = 10) => new File([new Uint8Array(size)], 'photo', { type });
const apiError = (status: number, body: unknown = {}) =>
  new ApiError({ method: 'POST', url: '/x' }, { body, ok: false, status, statusText: '', url: '/x' }, 'Request failed');

beforeEach(() => {
  scale.mockReset();
});

async function addWith(upload: (file: File) => Promise<string>, picked: File) {
  const onUploaded = vi.fn();
  const { result } = renderHook(() => useImageUploads({ upload, onUploaded, remaining: 3 }));
  await act(() => result.current.addFiles([picked]));
  return { problem: result.current.problem, onUploaded };
}

it('refuses a file that is not a JPEG, PNG or WebP before uploading', async () => {
  const upload = vi.fn();
  const { problem } = await addWith(upload, file('image/heic'));
  expect(problem).toEqual({ kind: 'type' });
  expect(upload).not.toHaveBeenCalled();
});

it('uploads a small photo as it is', async () => {
  const upload = vi.fn().mockResolvedValue('id-1');
  const picked = file('image/png');
  const { problem, onUploaded } = await addWith(upload, picked);
  expect(upload).toHaveBeenCalledWith(picked);
  expect(onUploaded).toHaveBeenCalledWith('id-1');
  expect(problem).toBeNull();
  expect(scale).not.toHaveBeenCalled();
});

it('shrinks a very large photo in the browser before uploading it', async () => {
  const smaller = file('image/jpeg', 100);
  scale.mockResolvedValue(smaller);
  const upload = vi.fn().mockResolvedValue('id-2');
  await addWith(upload, file('image/jpeg', 11 * MB));
  expect(scale).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ maxBytes: MB, output: 'jpeg' }));
  expect(upload).toHaveBeenCalledExactlyOnceWith(smaller);
});

const refused = apiError(400, { message: 'FileUploadValidationError' });

it.each([refused, apiError(413)])('tries a smaller version once when the server refuses the photo', async (error) => {
  const smaller = file('image/jpeg', 100);
  scale.mockResolvedValue(smaller);
  const picked = file('image/jpeg', 2 * MB);
  const upload = vi.fn().mockRejectedValueOnce(error).mockResolvedValue('id-3');
  const { problem, onUploaded } = await addWith(upload, picked);
  expect(upload.mock.calls).toEqual([[picked], [smaller]]);
  expect(onUploaded).toHaveBeenCalledWith('id-3');
  expect(problem).toBeNull();
});

it('leaves the answer to the server when the browser cannot shrink a photo', async () => {
  scale.mockRejectedValue(new Error('no canvas'));
  const picked = file('image/webp', 11 * MB);
  const accepting = vi.fn().mockResolvedValue('id-4');
  expect((await addWith(accepting, picked)).problem).toBeNull();
  expect(accepting).toHaveBeenCalledExactlyOnceWith(picked);

  const refusing = vi.fn().mockRejectedValue(refused);
  expect((await addWith(refusing, picked)).problem).toEqual({ kind: 'refused' });
  expect(refusing).toHaveBeenCalledTimes(1);
});

it.each([
  [apiError(429), { kind: 'rateLimited' }],
  [
    apiError(400, { message: 'The file is not a readable JPEG, PNG or WebP image.' }),
    {
      kind: 'rejected',
      message: 'The file is not a readable JPEG, PNG or WebP image.',
    },
  ],
  [apiError(400), { kind: 'upload' }],
  [apiError(500), { kind: 'upload' }],
  [new Error('offline'), { kind: 'upload' }],
])('tells why the server refused the upload (%s)', async (error, expected) => {
  const { problem, onUploaded } = await addWith(vi.fn().mockRejectedValue(error), file('image/jpeg'));
  expect(problem).toEqual(expected);
  expect(onUploaded).not.toHaveBeenCalled();
});
