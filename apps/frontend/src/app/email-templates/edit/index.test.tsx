import { useImperativeHandle, useReducer, type Ref } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditEmailTemplatePage } from './index';
import { CONTENT_PLACEHOLDER, CHROME_CLASS } from './mjmlLayout';
const state = vi.hoisted(() => ({
  template: {
    subject: 'Welcome',
    body: '<mj-section><mj-column><mj-text>Hello</mj-text></mj-column></mj-section>',
    variables: ['username'],
    plugin: undefined as undefined | { name: string; label: { en: string; de: string } },
  },
  layout: '',
  settled: true,
  loaded: true,
  update: vi.fn(),
  /** What the page does with every stored template, whoever asked for it. */
  stored: undefined as undefined | ((saved: object, variables: object) => void),
  reset: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  editor: {} as {
    ref?: Ref<{ flush: () => Promise<void> }>;
    initialValue: string;
    onChange: (body: string) => void;
    language: string;
    headMjml?: string;
    lockClass?: string;
  },
  /** What was typed into the canvas but not reported yet. */
  unreported: undefined as string | undefined,
  flushError: null as Error | null,
  language: 'en',
  liveContent: '',
  refresh: () => undefined as void,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useEmailTemplateControllerFindOne: () => {
    const [, refresh] = useReducer((n: number) => n + 1, 0);
    state.refresh = refresh;
    return { data: state.loaded ? state.template : undefined };
  },
  useEmailLayoutControllerFindGlobal: () => ({
    data: { body: state.layout },
    isSuccess: state.settled,
    isError: false,
  }),
  UseEmailTemplateControllerFindOneKeyFn: (options: object) => ['template', options],
  useEmailTemplateControllerUpdate: (_key: unknown, options?: { onSuccess: typeof state.stored }) => {
    state.stored = options?.onSuccess;
    return { mutate: state.update };
  },
  useEmailTemplateControllerResetToDefault: () => ({ mutateAsync: state.reset }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, language: state.language }),
  }))()),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('./MjmlVisualEditor', () => ({
  MjmlVisualEditor: (props: typeof state.editor) => {
    state.editor = props;
    // Like the real editor: the text being typed is reported asynchronously, and only when there is any.
    useImperativeHandle(props.ref, () => ({
      flush: async () => {
        await Promise.resolve();
        if (state.flushError) throw state.flushError;
        if (state.unreported !== undefined) props.onChange(state.unreported);
        state.unreported = undefined;
      },
    }));
    return (
      <textarea
        aria-label="Email body"
        defaultValue={props.initialValue}
        onChange={(event) => props.onChange(event.target.value)}
      />
    );
  },
}));
vi.mock('./TranslationsSection', () => ({
  TranslationsSection: ({ liveContent }: { liveContent: string }) => {
    state.liveContent = liveContent;
    return <div>Translations editor</div>;
  },
}));
let queryClient = new QueryClient();
function Fixture({ type = 'welcome' }: { type?: string }) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/settings/email/templates/${type}`]}>
        <Routes>
          <Route path="/settings/email/templates/:type" element={<EditEmailTemplatePage />} />
          <Route path="/settings/email/templates" element={<div>Template list</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  queryClient = new QueryClient();
  state.template = {
    subject: 'Welcome',
    body: '<mj-section><mj-column><mj-text>Hello</mj-text></mj-column></mj-section>',
    variables: ['username'],
    plugin: undefined,
  };
  state.layout = '';
  state.settled = true;
  state.loaded = true;
  state.language = 'en';
  state.unreported = undefined;
  state.flushError = null;
});
afterEach(cleanup);
const save = () => fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
it('waits for layout resolution and preserves unsaved canvas changes across background refetches', async () => {
  state.settled = false;
  render(<Fixture />);
  expect(screen.queryByRole('textbox')).toBeNull();
  act(() => {
    state.settled = true;
    state.refresh();
  });
  const editor = await screen.findByRole('textbox', { name: 'Email body' });
  fireEvent.change(editor, { target: { value: '<mj-section>Draft</mj-section>' } });
  state.template = { ...state.template, body: '<mj-section>Server update</mj-section>', subject: 'Server subject' };
  act(() => state.refresh());
  expect(editor).toHaveValue('<mj-section>Draft</mj-section>');
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update).toHaveBeenCalledWith(
    { path: { type: 'welcome' }, body: { subject: 'Welcome', body: '<mj-section>Draft</mj-section>' } },
    expect.any(Object),
  );
  act(() => state.update.mock.calls[0][1].onSuccess());
  expect(state.success).toHaveBeenCalledWith({ title: 'toast.saveSuccess' });
});
it('names a core template by the app translations and a plugin template by its label with the plugin name', async () => {
  const { unmount } = render(<Fixture />);
  await screen.findByRole('textbox');
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('templateType.welcome');
  expect(screen.queryByText('pluginChip')).toBeNull();
  unmount();

  state.template = {
    ...state.template,
    plugin: { name: 'reservations', label: { en: 'Booking confirmed', de: 'Buchung bestätigt' } },
  };
  render(<Fixture />);
  await screen.findByRole('textbox');
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Booking confirmed');
  expect(screen.getByText('pluginChip')).toBeInTheDocument();
});
it('shows a placeholder instead of a raw translation key while a plugin template loads', () => {
  state.loaded = false;
  render(<Fixture type="plugin.reservations.booking-confirmed" />);
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  expect(screen.queryByText(/templateType\./)).toBeNull();
  expect(document.querySelector('[data-cy="edit-email-template-title-skeleton"]')).not.toBeNull();

  state.template = {
    ...state.template,
    plugin: { name: 'reservations', label: { en: 'Booking confirmed', de: 'Buchung bestätigt' } },
  };
  act(() => {
    state.loaded = true;
    state.refresh();
  });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Booking confirmed');
});
it('lets a long title wrap instead of forcing one line', async () => {
  render(<Fixture />);
  await screen.findByRole('textbox');
  const heading = screen.getByRole('heading', { level: 1 });
  expect(heading).not.toHaveClass('whitespace-nowrap');
  expect(heading).toHaveClass('min-w-0');
});
it('wraps global chrome for display and strips it from saved template content', async () => {
  state.layout = `<mjml><mj-head><mj-title>Brand</mj-title></mj-head><mj-body><mj-section><mj-column><mj-text>Header</mj-text></mj-column></mj-section>${CONTENT_PLACEHOLDER}</mj-body></mjml>`;
  render(<Fixture />);
  await screen.findByRole('textbox');
  expect(state.editor.lockClass).toBe(CHROME_CLASS);
  expect(state.editor.headMjml).toContain('Brand');
  expect(state.editor.initialValue).toContain('Header');
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update.mock.calls[0][0].body.body).toBe(state.template.body);
  fireEvent.click(screen.getByRole('button', { name: 'actions.translations' }));
  expect(await screen.findByText('Translations editor')).toBeTruthy();
  expect(state.liveContent).toBe('Welcome\n' + state.template.body);
});
it('reports save errors and blocks malformed wrapped documents', async () => {
  state.layout = `<mjml><mj-body>${CONTENT_PLACEHOLDER}</mj-body></mjml>`;
  render(<Fixture />);
  const editor = await screen.findByRole('textbox');
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  act(() => {
    state.update.mock.calls[0][1].onError({ body: { message: ['Invalid template', 'Second'] } });
    state.update.mock.calls[0][1].onSettled();
  });
  expect(state.error).toHaveBeenCalledWith({ title: 'toast.saveError', description: 'Invalid template' });
  state.update.mockClear();
  fireEvent.change(editor, { target: { value: '<mjml><broken>' } });
  save();
  await waitFor(() =>
    expect(state.error).toHaveBeenLastCalledWith({ title: 'toast.saveError', description: 'toast.extractError' }),
  );
  expect(state.update).not.toHaveBeenCalled();
  // Corrected, it can be saved.
  fireEvent.change(editor, { target: { value: state.editor.initialValue } });
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
});
it('requires reset confirmation and reseeds the editor from the reset response', async () => {
  render(<Fixture />);
  await screen.findByRole('textbox');
  fireEvent.click(screen.getByRole('button', { name: 'actions.resetToDefault' }));
  state.reset.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(await screen.findByRole('button', { name: 'resetConfirm.confirm' }));
  expect(state.reset).toHaveBeenCalledWith({ path: { type: 'welcome' } });
  await waitFor(() => expect(state.error).toHaveBeenCalledWith({ title: 'toast.resetError' }));
  state.reset.mockResolvedValueOnce({
    subject: 'Default subject',
    body: '<mj-section>Default body</mj-section>',
  });
  fireEvent.click(screen.getByRole('button', { name: 'resetConfirm.confirm' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(await screen.findByRole('textbox')).toHaveValue('<mj-section>Default body</mj-section>');
  expect(state.success).toHaveBeenCalledWith({ title: 'toast.resetSuccess' });
  fireEvent.click(screen.getByRole('button', { name: 'actions.back' }));
  expect(screen.getByText('Template list')).toBeTruthy();
});
describe('text the canvas has not reported yet', () => {
  const typed = '<mj-section>Typed</mj-section>';
  async function mount() {
    const view = render(<Fixture />);
    await screen.findByRole('textbox');
    state.unreported = typed;
    return view;
  }
  it('is part of a save, which is sent once however often Save is pressed', async () => {
    await mount();
    save();
    save();
    await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
    expect(state.update.mock.calls[0][0].body.body).toBe(typed);
    save();
    await act(async () => undefined);
    expect(state.update).toHaveBeenCalledOnce();
    act(() => state.update.mock.calls[0][1].onSettled());
    save();
    await waitFor(() => expect(state.update).toHaveBeenCalledTimes(2));
  });
  it('is part of what the translations drawer shows', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'actions.translations' }));
    expect(await screen.findByText('Translations editor')).toBeTruthy();
    expect(state.liveContent).toBe('Welcome\n' + typed);
  });
  it('stays in the canvas when the app language changes, and is what Save sends', async () => {
    await mount();
    state.language = 'de';
    act(() => state.refresh());
    await waitFor(() => expect(state.editor.language).toBe('de'));
    expect(screen.getByRole('textbox', { name: 'Email body' })).toHaveValue(typed);
    save();
    await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
    expect(state.update.mock.calls[0][0].body.body).toBe(typed);
  });
});
it('sends an untouched body unchanged, also after a language change', async () => {
  // Wrapping it in the layout and taking it out again writes `<br />` as `<br/>`.
  state.layout = `<mjml><mj-body>${CONTENT_PLACEHOLDER}</mj-body></mjml>`;
  state.template = {
    ...state.template,
    body: '<mj-section>\n  <mj-column><mj-text>Hello<br />you</mj-text></mj-column>\n</mj-section>',
  };
  render(<Fixture />);
  await screen.findByRole('textbox');
  state.language = 'de';
  act(() => state.refresh());
  await waitFor(() => expect(state.editor.language).toBe('de'));
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update.mock.calls[0][0].body.body).toBe(state.template.body);
});

it('opens the translations and keeps the running editor when the typed text cannot be read', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  state.flushError = new Error('GrapesJS failed');
  const view = render(<Fixture />);
  const canvas = await screen.findByLabelText('Email body');
  fireEvent.click(screen.getByRole('button', { name: 'actions.translations' }));
  expect(await screen.findByText('Translations editor')).toBeTruthy();
  state.language = 'de';
  view.rerender(<Fixture />);
  await waitFor(() => expect(logged).toHaveBeenCalledWith(expect.stringContaining('language'), state.flushError));
  expect(state.editor.language).toBe('en');
  expect(canvas.isConnected).toBe(true);
  logged.mockRestore();
});

it('loads the canvas after a language change that came before the template, and saves nothing until then', async () => {
  state.loaded = false;
  render(<Fixture />);
  state.language = 'de';
  await act(async () => state.refresh());
  expect(screen.getByRole('button', { name: 'actions.save' })).toBeDisabled();
  state.loaded = true;
  act(() => state.refresh());
  expect(await screen.findByRole('textbox', { name: 'Email body' })).toHaveValue(state.template.body);
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update.mock.calls[0][0].body).toEqual({ subject: 'Welcome', body: state.template.body });
});

it('sends nothing when the typed text cannot be read, and saves once it can', async () => {
  render(<Fixture />);
  await screen.findByRole('textbox');
  state.flushError = new Error('GrapesJS failed');
  save();
  await waitFor(() => expect(state.error).toHaveBeenCalledWith({ title: 'toast.saveError' }));
  expect(state.update).not.toHaveBeenCalled();
  state.flushError = null;
  save();
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
});

it('remembers the stored template for the next opening, with the plugin it is from', async () => {
  const key = ['template', { path: { type: 'welcome' } }];
  const plugin = { name: 'reservations', label: { en: 'Booking', de: 'Buchung' } };
  queryClient.setQueryData(key, { ...state.template, plugin });
  render(<Fixture />);
  await screen.findByRole('textbox');
  act(() => state.stored?.({ subject: 'Hi', body: '<mj-section>New</mj-section>' }, { path: { type: 'welcome' } }));
  expect(queryClient.getQueryData(key)).toMatchObject({ subject: 'Hi', body: '<mj-section>New</mj-section>', plugin });
});
