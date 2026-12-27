// @vitest-environment jsdom
// Uploading: a sliced file the printer cannot print is still asked about, and leaving during an upload stays left.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SlicerPrinter } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { UploadButton } from '../shared/UploadButton';
import { slicerContext } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { createFile, fetchSlicer, uploadSliced } from './slicerApi';
import { UploadModelButton } from './UploadModelButton';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  createFile: vi.fn(),
  fetchSlicer: vi.fn(),
  uploadSliced: vi.fn(),
}));

const printer: SlicerPrinter = {
  id: 3,
  name: 'A1 mini',
  resourceId: 1,
  online: true,
  extensions: ['.gcode', '.3mf'],
  slices: true,
  volume: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
});
afterEach(cleanup);

const choose = (selector: string, name: string) =>
  fireEvent.change(document.querySelector<HTMLInputElement>(selector) as HTMLInputElement, {
    target: { files: [new File(['x'], name)] },
  });

it('asks for the printers of a sliced file the printer the person came for cannot print', async () => {
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('Sliced.', 400, 'model_sliced_unprintable'));
  vi.mocked(uploadSliced).mockResolvedValue({
    id: 8,
    name: 'gear.3mf',
    printerModel: null,
    printerIds: [],
    isElsewhere: false,
    candidates: [{ printerId: 4, name: 'Prusa', refusal: null, named: false }],
  });
  mount(<UploadModelButton label="Upload file" printers={[printer]} printerId={3} from={null} />, '/printer-slicer');
  choose('[data-cy=printers-model-input]', 'gear.3mf');
  expect(await screen.findByRole('option', { name: /Prusa/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Keep file' })).toBeTruthy();
});

it.each([
  [
    'on the 3D printing page',
    '[data-cy=printers-model-input]',
    <UploadModelButton key="page" label="Upload file" printers={[printer]} printerId={3} from={null} />,
  ],
  [
    'on a printer',
    '[data-cy=printers-upload-input]',
    <UploadButton key="printer" printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />,
  ],
])('does not take anybody back who left during an upload %s', async (_where, input, button) => {
  let created: (value: { id: number }) => void = () => undefined;
  vi.mocked(createFile).mockImplementation(
    () => new Promise((resolve) => (created = resolve as (value: { id: number }) => void)),
  );
  const { router, unmount } = mount(button, '/printer-slicer');
  // A printer's button takes models only once it knows that there is a slicer.
  await waitFor(() => expect(document.querySelector<HTMLInputElement>(input)?.accept).toContain('.stl'));
  choose(input, 'gear.stl');
  await waitFor(() => expect(createFile).toHaveBeenCalled());
  unmount();
  await act(async () => created({ id: 12 }));
  expect(router.state.location.pathname).toBe('/printer-slicer');
});
