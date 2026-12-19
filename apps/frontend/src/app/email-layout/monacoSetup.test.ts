const state = vi.hoisted(() => ({ config: vi.fn(), worker: vi.fn() }));

vi.mock('@monaco-editor/react', () => ({ loader: { config: state.config } }));
vi.mock('monaco-editor/editor/editor.api', () => ({ editor: {} }));
vi.mock('monaco-editor/features/register.all', () => ({}));
vi.mock('monaco-editor/editor/editor.worker?worker', () => ({
  default: function EditorWorker(this: object) {
    state.worker();
  },
}));

it('serves Monaco and its editor worker from the app bundle instead of a CDN', async () => {
  const monaco = await import('monaco-editor/editor/editor.api');
  await import('./monacoSetup');
  expect(state.config).toHaveBeenCalledWith({ monaco });
  globalThis.MonacoEnvironment?.getWorker?.('editorWorkerService', 'mjml');
  expect(state.worker).toHaveBeenCalledTimes(1);
});
