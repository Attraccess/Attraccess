import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImageUpload } from './index';
const mocks = vi.hoisted(() => ({ error: vi.fn(), process: vi.fn() }));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key }) }))()),
}));
vi.mock('../toastProvider', () => ({ useToastMessage: () => ({ error: mocks.error }) }));
vi.mock('./imageProcessing', () => ({ processImageWithAutoScale: mocks.process }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('previews selected files, releases the object URL and removes existing images', async () => {
  const change = vi.fn();
  const file = new File(['image'], 'photo.png', { type: 'image/png' });
  const view = render(<ImageUpload id="photo" label="Photo" onChange={change} currentImageUrl="/old.png" />);
  expect(screen.getByAltText('previewAlt')).toHaveAttribute('src', '/old.png');
  fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [file] } });
  await waitFor(() => expect(change).toHaveBeenCalledWith(file));
  expect(screen.getByAltText('previewAlt')).toHaveAttribute('src', 'blob:preview');
  fireEvent.click(screen.getByRole('button', { name: 'removeImage' }));
  expect(change).toHaveBeenLastCalledWith(null);
  expect(screen.queryByAltText('previewAlt')).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  view.unmount();
});
it('rejects unsupported types and handles empty selection', async () => {
  const change = vi.fn();
  render(<ImageUpload id="photo" label="Photo" onChange={change} />);
  const input = screen.getByLabelText('Photo');
  fireEvent.change(input, { target: { files: [new File(['text'], 'file.txt', { type: 'text/plain' })] } });
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'invalidFileType' })));
  fireEvent.change(input, { target: { files: [] } });
  // `null` would ask the owner to remove the current image.
  expect(change).not.toHaveBeenCalled();
});
it('leaves the size limit to the server unless the caller sets one', async () => {
  const change = vi.fn();
  const huge = new File(['image'], 'large.png', { type: 'image/png' });
  Object.defineProperty(huge, 'size', { value: 11 * 1024 * 1024 });
  const view = render(<ImageUpload id="photo" label="Photo" onChange={change} />);
  fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [huge] } });
  await waitFor(() => expect(change).toHaveBeenCalledWith(huge));
  expect(mocks.error).not.toHaveBeenCalled();
  view.unmount();

  mocks.process.mockResolvedValue(huge);
  render(<ImageUpload id="photo" label="Photo" onChange={change} autoScale={{ maxBytes: 1000 }} />);
  fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [huge] } });
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'fileTooLarge' })));
  expect(change).toHaveBeenCalledTimes(1);
});
it('scales dropped images and handles drag state and empty drops', async () => {
  const change = vi.fn();
  const processed = new File(['scaled'], 'scaled.webp', { type: 'image/webp' });
  mocks.process.mockResolvedValue(processed);
  render(<ImageUpload id="photo" label="Photo" onChange={change} autoScale={{ maxBytes: 1000 }} />);
  const target = screen.getByLabelText('Photo').parentElement as HTMLElement;
  fireEvent.dragOver(target);
  expect(target.className).toContain('border-accent');
  fireEvent.dragLeave(target);
  expect(target.className).not.toContain('border-accent');
  fireEvent.drop(target, { dataTransfer: { files: [] } });
  expect(change).not.toHaveBeenCalled();
  const original = new File(['raw'], 'raw.png', { type: 'image/png' });
  fireEvent.drop(target, { dataTransfer: { files: [original] } });
  await waitFor(() => expect(change).toHaveBeenCalledWith(processed));
  expect(mocks.process).toHaveBeenCalledWith(original, { maxBytes: 1000 });
});
it.each(['select', 'drop'])('keeps the choice when the file of a later %s cannot be used', async (mode) => {
  const change = vi.fn();
  const original = new File(['raw'], 'raw.png', { type: 'image/png' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    <ImageUpload
      id="photo"
      label="Photo"
      onChange={change}
      currentImageUrl="/old.png"
      autoScale={{ maxBytes: 1000 }}
    />,
  );
  const input = screen.getByLabelText('Photo');
  const submit = () =>
    mode === 'select'
      ? fireEvent.change(input, { target: { files: [original] } })
      : fireEvent.drop(input.parentElement as HTMLElement, { dataTransfer: { files: [original] } });

  mocks.process.mockRejectedValueOnce(new Error('Decode failed'));
  submit();
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'unreadable' })));
  expect(screen.getByAltText('previewAlt')).toHaveAttribute('src', '/old.png');
  expect(change).not.toHaveBeenCalled();

  mocks.process.mockResolvedValueOnce(original);
  submit();
  await waitFor(() => expect(change).toHaveBeenCalledWith(original));
  mocks.process.mockResolvedValueOnce(new File(['bad'], 'bad.txt', { type: 'text/plain' }));
  submit();
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'invalidFileType' })));
  expect(screen.getByAltText('previewAlt')).toHaveAttribute('src', 'blob:preview');
  expect(change).toHaveBeenCalledTimes(1);
});
it('removes the image inside a form without submitting the form', async () => {
  const change = vi.fn();
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={submit}>
      <ImageUpload id="photo" label="Photo" onChange={change} currentImageUrl="/old.png" />
    </form>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'removeImage' }));
  expect(submit).not.toHaveBeenCalled();
  expect(change).toHaveBeenLastCalledWith(null);
  expect(screen.queryByAltText('previewAlt')).toBeNull();
});
it.each(['select', 'drop'])('rejects a non-image on %s before auto-scaling it', async (mode) => {
  const change = vi.fn();
  render(<ImageUpload id="photo" label="Photo" onChange={change} autoScale={{ maxBytes: 1000 }} />);
  const input = screen.getByLabelText('Photo');
  const text = new File(['text'], 'notes.txt', { type: 'text/plain' });
  if (mode === 'select') fireEvent.change(input, { target: { files: [text] } });
  else fireEvent.drop(input.parentElement as HTMLElement, { dataTransfer: { files: [text] } });
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'invalidFileType' })));
  expect(mocks.process).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});
it('clears the file input on remove so the same file can be chosen again', async () => {
  const change = vi.fn();
  const file = new File(['image'], 'photo.png', { type: 'image/png' });
  render(<ImageUpload id="photo" label="Photo" onChange={change} />);
  const input = screen.getByLabelText('Photo') as HTMLInputElement;
  await userEvent.upload(input, file);
  await waitFor(() => expect(change).toHaveBeenCalledWith(file));
  expect(input.files).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'removeImage' }));
  expect(input.value).toBe('');
  expect(input.files).toHaveLength(0);
  expect(input).toHaveFocus();
});
it('converts other image types when auto-scaling and rejects them without it', async () => {
  const change = vi.fn();
  const gif = new File(['gif'], 'anim.gif', { type: 'image/gif' });
  const converted = new File(['scaled'], 'anim.jpg', { type: 'image/jpeg' });
  mocks.process.mockResolvedValue(converted);
  const view = render(<ImageUpload id="photo" label="Photo" onChange={change} autoScale={{ maxBytes: 1000 }} />);
  fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [gif] } });
  await waitFor(() => expect(change).toHaveBeenCalledWith(converted));
  expect(mocks.error).not.toHaveBeenCalled();
  view.unmount();
  render(<ImageUpload id="photo" label="Photo" onChange={change} />);
  fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [gif] } });
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'invalidFileType' })));
});
it('disables removing the image when the upload is disabled', () => {
  render(<ImageUpload id="photo" label="Photo" onChange={vi.fn()} currentImageUrl="/old.png" disabled />);
  expect(screen.getByRole('button', { name: 'removeImage' })).toBeDisabled();
});
