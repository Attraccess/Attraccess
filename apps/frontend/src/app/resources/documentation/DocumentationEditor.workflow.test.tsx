import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DocumentationEditor } from './DocumentationEditor';
const state = vi.hoisted(() => ({
  resource: undefined as
    undefined | { name: string; documentationType?: string; documentationMarkdown?: string; documentationUrl?: string },
  loading: false,
  error: false,
  failure: undefined as unknown,
  pending: false,
  refetch: vi.fn(),
  mutate: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  toastError: vi.fn(),
  options: {} as { onSuccess: () => void; onError: () => void },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key }) }))()),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.toastError }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('@attraccess/react-query-client', () => ({
  DocumentationType: { MARKDOWN: 'markdown', URL: 'url' },
  UseGetOneResourceByIdKeyFn: ({ path: { id } }: { path: { id: number } }) => ['resource', id],
  useGetAllResourcesKey: 'resources',
  useGetOneResourceById: () => ({
    data: state.resource,
    isLoading: state.loading,
    isError: state.error,
    error: state.failure,
    refetch: state.refetch,
  }),
  useUpdateOneResource: (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.mutate, isPending: state.pending };
  },
}));
function Location() {
  return <output>{useLocation().pathname}</output>;
}
function editorTree() {
  return (
    <MemoryRouter initialEntries={['/resources/7/documentation']}>
      <Location />
      <Routes>
        <Route path="/resources/:id/documentation" element={<DocumentationEditor />} />
        <Route path="*" element={<div>Destination</div>} />
      </Routes>
    </MemoryRouter>
  );
}
function open() {
  return render(editorTree());
}
function save() {
  fireEvent.click(screen.getAllByRole('button', { name: 'actions.save' })[0]);
}
beforeEach(() => {
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
  vi.clearAllMocks();
  state.resource = { name: 'Laser' };
  state.loading = false;
  state.error = false;
  state.failure = undefined;
  state.pending = false;
});
afterEach(cleanup);
it('renders loading, missing and recoverable error states', () => {
  state.loading = true;
  let view = open();
  expect(document.querySelector('[data-cy="documentation-editor-loading-spinner"]')).toBeTruthy();
  view.unmount();
  state.loading = false;
  state.resource = undefined;
  view = open();
  expect(screen.getByText('notFound.message')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.backToResources' }));
  expect(screen.getByRole('status').textContent).toBe('/resources');
  view.unmount();
  state.error = true;
  state.failure = new Error('Unavailable');
  view = open();
  expect(screen.getByText('Unavailable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.retry' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  view.unmount();
  state.failure = {};
  open();
  expect(screen.getByText('error.unknown')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.backToResources' }));
  expect(screen.getByRole('status').textContent).toBe('/resources');
});
it('validates URL content and saves only the selected documentation format', () => {
  state.resource = { name: 'Laser', documentationType: 'markdown', documentationMarkdown: '# Old' };
  open();
  fireEvent.click(screen.getByRole('radio', { name: 'documentationType.url' }));
  for (const value of ['', '   ']) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value } });
    save();
    expect(screen.getByText('validation.urlRequired')).toBeTruthy();
  }
  for (const value of [
    'invalid',
    'example.test/manual',
    'https:example.test',
    'ftp://example.test',
    // eslint-disable-next-line no-script-url -- The kind of link that must be refused.
    'javascript:void(0)',
  ]) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value } });
    save();
    expect(screen.getByText('validation.invalidUrl')).toBeTruthy();
  }
  expect(state.mutate).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '  https://example.test/manual ' } });
  fireEvent.submit(document.querySelector('form')!);
  expect(state.mutate).toHaveBeenCalledWith({
    path: { id: 7 },
    body: {
      documentationType: 'url',
      documentationMarkdown: undefined,
      documentationUrl: 'https://example.test/manual',
    },
  });
  act(() => state.options.onSuccess());
  expect(state.invalidate.mock.calls).toEqual([[{ queryKey: ['resource', 7] }], [{ queryKey: ['resources'] }]]);
  expect(state.success).toHaveBeenCalledWith({
    title: 'notifications.saveSuccess.title',
    description: 'notifications.saveSuccess.description',
  });
  expect(screen.getByRole('status').textContent).toBe('/resources/7');
});
it.each([
  { type: 'url', bad: 'ftp://example.test', error: 'validation.invalidUrl', good: 'https://example.test/manual' },
  { type: 'markdown', bad: '', error: 'validation.markdownRequired', good: '# Safety' },
])('saves with the footer button once a refused $type value is corrected', ({ type, bad, error, good }) => {
  state.resource = { name: 'Laser', documentationType: type };
  open();
  const footerSave = document.querySelector('[data-cy="documentation-editor-footer-save-button"]') as HTMLElement;
  if (bad) fireEvent.change(screen.getByRole('textbox'), { target: { value: bad } });
  fireEvent.click(footerSave);
  expect(screen.getByText(error)).toBeTruthy();
  expect(state.mutate).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole('textbox'), { target: { value: good } });
  fireEvent.click(footerSave);
  expect(screen.queryByText(error)).toBeNull();
  expect(state.mutate).toHaveBeenCalledOnce();
});
it('validates markdown, previews its rendered content and retains the draft after a save failure', () => {
  open();
  fireEvent.click(screen.getByRole('radio', { name: 'documentationType.markdown' }));
  save();
  expect(screen.getByText('validation.markdownRequired')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'preview' }));
  expect(screen.getByText('markdownContent.placeholder')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'edit' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '# Safety instructions' } });
  fireEvent.click(screen.getByRole('tab', { name: 'preview' }));
  expect(screen.getByRole('heading', { name: 'Safety instructions' })).toBeTruthy();
  save();
  expect(state.mutate).toHaveBeenCalledWith({
    path: { id: 7 },
    body: {
      documentationType: 'markdown',
      documentationMarkdown: '# Safety instructions',
      documentationUrl: undefined,
    },
  });
  act(() => state.options.onError());
  expect(state.toastError).toHaveBeenCalledWith({
    title: 'notifications.saveError.title',
    description: 'notifications.saveError.description',
  });
  expect(screen.getByRole('heading', { name: 'Safety instructions' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
  expect(screen.getByRole('status').textContent).toBe('/resources/7');
});
it('loads existing URL documentation and disables editing while saving', () => {
  state.resource = { name: 'Laser', documentationType: 'url', documentationUrl: 'https://example.test/existing' };
  state.pending = true;
  open();
  expect(screen.getByRole('textbox')).toHaveValue('https://example.test/existing');
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'documentationType.markdown' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'actions.cancel' })).toBeDisabled();
});
it('keeps an unsaved draft when a background refetch fails and the retry succeeds', () => {
  // A failed refetch keeps the cached resource but shows the error view in place of the form; Retry
  // then shows the form again. The operator's edit must still be in it.
  state.resource = { name: 'Laser', documentationType: 'markdown', documentationMarkdown: '# Old' };
  const view = open();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '# Unsaved edit' } });

  state.error = true;
  state.failure = new Error('Unavailable');
  view.rerender(editorTree());
  expect(screen.getByText('Unavailable')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();

  state.error = false;
  state.failure = undefined;
  state.loading = true;
  view.rerender(editorTree());
  state.loading = false;
  view.rerender(editorTree());

  expect(screen.getByRole('textbox')).toHaveValue('# Unsaved edit');
});
