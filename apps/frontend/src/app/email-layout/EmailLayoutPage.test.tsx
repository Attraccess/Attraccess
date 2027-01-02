import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useImperativeHandle, type Ref } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EmailLayoutPage } from './EmailLayoutPage';
const state = vi.hoisted(() => ({
  body: '<mjml><mj-head><mj-title>Brand</mj-title></mj-head><mj-body>{{content}}</mj-body></mjml>' as
    string | undefined,
  error: false,
  refetch: vi.fn(),
  update: vi.fn(),
  stored: undefined as undefined | ((saved: object) => void),
  reset: vi.fn(),
  success: vi.fn(),
  toastError: vi.fn(),
  register: vi.fn(),
  setLanguage: vi.fn(),
  /** Typed into the canvas but not reported yet, as a change of the whole document. */
  unreported: undefined as undefined | ((document: string) => string),
  flushError: null as Error | null,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useEmailLayoutControllerFindGlobal: () => ({
    data: state.body ? { body: state.body } : undefined,
    isError: state.error,
    refetch: state.refetch,
  }),
  UseEmailLayoutControllerFindGlobalKeyFn: () => ['layout'],
  useEmailLayoutControllerUpdate: (_key: unknown, options?: { onSuccess: typeof state.stored }) => {
    state.stored = options?.onSuccess;
    return { mutate: state.update };
  },
  useEmailLayoutControllerResetToDefault: () => ({ mutateAsync: state.reset }),
}));
vi.mock('@attraccess/ui', () => ({ useAppTheme: () => ({ resolvedTheme: 'dark' }) }));
vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.toastError }),
}));
vi.mock('../email-templates/edit/MjmlVisualEditor', () => ({
  MjmlVisualEditor: ({
    ref,
    initialValue,
    onChange,
    headMjml,
    language,
  }: {
    ref: Ref<{ flush: () => Promise<void> }>;
    initialValue: string;
    onChange: (value: string) => void;
    headMjml: string;
    language: string;
  }) => {
    useImperativeHandle(ref, () => ({
      flush: async () => {
        await Promise.resolve();
        if (state.flushError) throw state.flushError;
        if (state.unreported) onChange(state.unreported(initialValue));
        state.unreported = undefined;
      },
    }));
    return (
      <div data-testid="canvas" lang={language}>
        <textarea
          aria-label="Layout body"
          defaultValue={initialValue}
          onChange={(event) => onChange(event.target.value)}
        />
        <output>{headMjml}</output>
      </div>
    );
  },
}));
// Keeps the real Monaco (and its worker) out of jsdom.
vi.mock('./monacoSetup', () => ({}));
vi.mock('@monaco-editor/react', () => ({
  default: ({
    value,
    onChange,
    onMount,
  }: {
    value: string;
    onChange: (value: string) => void;
    onMount: (...args: unknown[]) => void;
  }) => (
    <textarea
      aria-label="Styles code"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      ref={(node) => {
        if (node)
          onMount(
            { getModel: () => ({ getLanguageId: () => 'plaintext' }) },
            {
              languages: { getLanguages: () => [], register: state.register },
              editor: { setModelLanguage: state.setLanguage },
            },
          );
      }}
    />
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.body = '<mjml><mj-head><mj-title>Brand</mj-title></mj-head><mj-body>{{content}}</mj-body></mjml>';
  state.error = false;
  state.unreported = undefined;
  state.flushError = null;
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));
const savedBody = async () => {
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  return state.update.mock.calls[0][0].body.body as string;
};
const typed = (document: string) => document.replace('<mj-body>', '<mj-body><mj-text>Typed</mj-text>');
function mount(queryClient = new QueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<EmailLayoutPage />} />
          <Route path="/settings/email" element={<p>Email settings</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
it('preserves the placeholder and applies styles to the saved full document', async () => {
  mount();
  const body = await screen.findByRole('textbox', { name: 'Layout body' });
  expect((body as HTMLTextAreaElement).value).toContain('layout-content-placeholder');
  fireEvent.click(screen.getByRole('button', { name: 'Styles' }));
  const code = screen.getByRole('textbox', { name: 'Styles code' });
  expect(code).toHaveValue('<mj-head><mj-title>Brand</mj-title></mj-head>');
  fireEvent.change(code, { target: { value: '<mj-head><mj-title>New brand</mj-title></mj-head>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(screen.getByText(/New brand/, { selector: 'output' })).toBeTruthy());
  expect(state.register).toHaveBeenCalledWith({ id: 'mjml', extensions: ['.mjml'], aliases: ['MJML', 'mjml'] });
  expect(state.setLanguage).toHaveBeenCalledWith(expect.anything(), 'mjml');
  await savedBody();
  expect(state.update).toHaveBeenCalledWith(
    {
      body: {
        body: '<mjml><mj-head><mj-title>New brand</mj-title></mj-head><mj-body>{{content}}</mj-body></mjml>',
      },
    },
    expect.anything(),
  );
  act(() => state.update.mock.calls[0][1].onSuccess());
  expect(state.success).toHaveBeenCalledWith({ title: 'Global email layout saved successfully.' });
  act(() => state.update.mock.calls[0][1].onError({ body: { message: ['Invalid layout'] } }));
  expect(state.toastError).toHaveBeenCalledWith({ title: 'Failed to save layout.', description: 'Invalid layout' });
  fireEvent.click(screen.getByRole('button', { name: 'Back to emails' }));
  expect(await screen.findByText('Email settings')).toBeInTheDocument();
});
it('rejects missing content placeholders and cancels unapplied style edits', async () => {
  mount();
  await screen.findByRole('textbox', { name: 'Layout body' });
  fireEvent.click(screen.getByRole('button', { name: 'Styles' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Styles code' }), { target: { value: 'discard' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Styles' }));
  expect(screen.getByRole('textbox', { name: 'Styles code' })).toHaveValue(
    '<mj-head><mj-title>Brand</mj-title></mj-head>',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Layout body' }), {
    target: { value: '<mjml><mj-body /></mjml>' },
  });
  save();
  await waitFor(() =>
    expect(state.toastError).toHaveBeenCalledWith({ title: 'The layout is missing the content placeholder.' }),
  );
  expect(state.update).not.toHaveBeenCalled();
  // Corrected, it can be saved.
  fireEvent.change(screen.getByRole('textbox', { name: 'Layout body' }), {
    target: { value: '<mjml><mj-body>{{content}}</mj-body></mjml>' },
  });
  await savedBody();
});
it('requires reset confirmation and reseeds from the returned default', async () => {
  mount();
  await screen.findByRole('textbox');
  fireEvent.click(screen.getByRole('button', { name: 'Reset to Default' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(state.reset).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Reset to Default' }));
  state.reset.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(await screen.findByRole('button', { name: 'Reset' }));
  await waitFor(() => expect(state.toastError).toHaveBeenCalledWith({ title: 'Layout could not be reset.' }));
  expect(screen.getByRole('alertdialog')).toBeTruthy();
  state.reset.mockResolvedValueOnce({
    body: '<mjml><mj-body><mj-section>Default header</mj-section>{{content}}</mj-body></mjml>',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  await waitFor(() =>
    expect((screen.getByRole('textbox', { name: 'Layout body' }) as HTMLTextAreaElement).value).toContain(
      'Default header',
    ),
  );
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});
it('offers retry after a failed initial load', () => {
  state.body = undefined;
  state.error = true;
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('saves text the canvas has not reported yet, once however often Save is pressed', async () => {
  mount();
  await screen.findByRole('textbox');
  state.unreported = typed;
  save();
  expect(await savedBody()).toContain('<mj-body><mj-text>Typed</mj-text>{{content}}</mj-body>');
  save();
  await act(async () => undefined);
  expect(state.update).toHaveBeenCalledOnce();
  act(() => state.update.mock.calls[0][1].onSettled());
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledTimes(2));
});
it('sends nothing when the typed text cannot be read, and saves once it can', async () => {
  mount();
  await screen.findByRole('textbox');
  state.flushError = new Error('GrapesJS failed');
  save();
  await waitFor(() => expect(state.toastError).toHaveBeenCalledWith({ title: 'Failed to save layout.' }));
  expect(state.update).not.toHaveBeenCalled();
  state.flushError = null;
  await savedBody();
});
it('remembers the stored layout for the next opening', async () => {
  const queryClient = new QueryClient();
  mount(queryClient);
  await screen.findByRole('textbox');
  act(() => state.stored?.({ body: '<mjml>New</mjml>' }));
  expect(queryClient.getQueryData(['layout'])).toEqual({ body: '<mjml>New</mjml>' });
});
it('sends an untouched layout unchanged', async () => {
  // Line breaks around the head, as in the bundled layout: the head is taken out for the canvas.
  state.body = '<mjml>\n  <mj-head><mj-title>Brand</mj-title></mj-head>\n\n  <mj-body>{{content}}</mj-body>\n</mjml>\n';
  mount();
  await screen.findByRole('textbox');
  expect(await savedBody()).toBe(state.body);
});
it('keeps text the canvas has not reported yet when styles are applied', async () => {
  mount();
  await screen.findByRole('textbox', { name: 'Layout body' });
  fireEvent.click(screen.getByRole('button', { name: 'Styles' }));
  state.unreported = typed;
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect((screen.getByLabelText('Layout body') as HTMLTextAreaElement).value).toContain('Typed'));
});
it('keeps text the canvas has not reported yet when the app language changes', async () => {
  mount();
  await screen.findByRole('textbox');
  state.unreported = typed;
  act(() => useTranslationState.setState({ language: 'de' }));
  await waitFor(() => expect(screen.getByTestId('canvas')).toHaveAttribute('lang', 'de'));
  expect((screen.getByLabelText('Layout body') as HTMLTextAreaElement).value).toContain('Typed');
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update.mock.calls[0][0].body.body).toContain('Typed');
});

it('keeps the canvas and the styles drawer when the typed text cannot be read', async () => {
  mount();
  await screen.findByRole('textbox', { name: 'Layout body' });
  fireEvent.click(screen.getByRole('button', { name: 'Styles' }));
  const canvas = screen.getByTestId('canvas');
  state.flushError = new Error('GrapesJS failed');
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(state.toastError).toHaveBeenCalledWith({ title: 'Failed to save layout.' }));
  expect(screen.getByTestId('canvas')).toBe(canvas);
  expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
});
