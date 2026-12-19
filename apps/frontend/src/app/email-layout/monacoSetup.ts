import { loader } from '@monaco-editor/react';
// The editor core only: the page registers a plain `mjml` language and needs no language contributions.
import * as monaco from 'monaco-editor/editor/editor.api';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

// Serve Monaco from this app's own bundle instead of @monaco-editor/react's default CDN download, with its editor
// worker as a same-origin module worker. Imported only by the (lazily loaded) email layout page.
globalThis.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });
