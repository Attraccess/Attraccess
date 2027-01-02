// @vitest-environment jsdom
// Uploading on the slicer page: a model opens in the editor, a sliced file is kept for its printers.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrintersApiError } from '../api';
import { mount } from '../test-utils';
import { createFile, deleteSliced, uploadSliced } from './slicerApi';
import { UploadModelButton } from './UploadModelButton';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  createFile: vi.fn(),
  deleteSliced: vi.fn(),
  uploadSliced: vi.fn(),
}));

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

const printer = {
  id: 3,
  name: 'A1 mini',
  resourceId: null,
  online: true,
  extensions: ['.gcode'],
  slices: true,
  volume: null,
};
const sliced = {
  id: 9,
  name: 'a.gcode',
  printerModel: null,
  printerIds: [] as number[],
  isElsewhere: false,
  candidates: [],
};

const upload = (name: string, extensions = printer.extensions) => {
  mount(<UploadModelButton label="Upload" printers={[{ ...printer, extensions }]} printerId={3} from={null} />);
  const input = document.querySelector<HTMLInputElement>('input[type=file]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['x'], name)] } });
};

it('creates a model file for the printer the person came for', async () => {
  vi.mocked(createFile).mockResolvedValue({ id: 5 });
  upload('part.stl');
  await waitFor(() => expect(createFile).toHaveBeenCalledWith(expect.any(File), 3));
  expect(uploadSliced).not.toHaveBeenCalled();
});

it('asks for the printers of a sliced file, and takes the file away when that is cancelled', async () => {
  vi.mocked(uploadSliced).mockResolvedValue(sliced);
  vi.mocked(deleteSliced).mockResolvedValue(undefined as never);
  upload('a.gcode');
  expect(await screen.findByText('For which printers was a.gcode sliced?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(deleteSliced).toHaveBeenCalledWith(9));
});

it('keeps a .3mf that turns out to hold G-code as a sliced file', async () => {
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('Sliced.', 400, 'model_sliced'));
  vi.mocked(uploadSliced).mockResolvedValue({ ...sliced, printerIds: [3] });
  upload('a.3mf');
  await waitFor(() => expect(uploadSliced).toHaveBeenCalled());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
  ['is sliced', () => Promise.resolve({ ...sliced, printerIds: [3] }), null],
  ['is none', () => Promise.reject(new PrintersApiError('Not sliced.', 400, 'file_not_sliced')), 'Too large.'],
])('takes a .3mf that is too large for a model as a sliced file when it %s', async (_what, answer, told) => {
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('Too large.', 413, 'model_too_large'));
  vi.mocked(uploadSliced).mockImplementation(answer);
  upload('a.3mf', ['.gcode', '.3mf']);
  await waitFor(() => expect(uploadSliced).toHaveBeenCalled());
  if (told) expect(await screen.findByText(told)).toBeTruthy();
  else expect(screen.queryByRole('alertdialog')).toBeNull();
});
