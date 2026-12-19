import { loader } from '@monaco-editor/react';
// The editor with all its features (find, folding, suggestions, context menu, ...), as the CDN build served it, but
// without the language packs: the page registers a plain `mjml` language, so only the generic editor worker is used.
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/features/register.all';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

// Serve Monaco from this app's own bundle instead of @monaco-editor/react's default CDN download, with its editor
// worker as a same-origin module worker. Imported only by the (lazily loaded) email layout page.
globalThis.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });
