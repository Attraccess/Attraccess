import { DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, Spinner } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Palette, RotateCcw } from 'lucide-react';
import Editor from '@monaco-editor/react';
import './monacoSetup';
import { MjmlVisualEditor, type MjmlVisualEditorHandle } from '../email-templates/edit/MjmlVisualEditor';
import { useEditorLanguage } from '../email-templates/edit/useEditorLanguage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { OnMount } from '@monaco-editor/react';
import { Button, ConfirmableButton, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAppTheme } from '@attraccess/ui';
import { useToastMessage } from '../../components/toastProvider';
import { CONTENT_PLACEHOLDER, splitHead } from '../email-templates/edit/mjmlLayout';
import {
  useEmailLayoutControllerFindGlobal,
  useEmailLayoutControllerUpdate,
  useEmailLayoutControllerResetToDefault as useResetLayoutToDefault,
  UseEmailLayoutControllerFindGlobalKeyFn as findGlobalEmailLayoutKey,
  type EmailLayoutResponseDto,
} from '@attraccess/react-query-client';
import en from './en.json';
import de from './de.json';

export const PLACEHOLDER_CLASS = 'layout-content-placeholder';

// The stored layout is a full <mjml> document with a raw {{content}} token in
// mj-body. GrapesJS would drop that bare text node, so for editing we swap it
// for a locked, visibly-marked section and swap back on save. The mj-head is
// split off too (GrapesJS has no mj-attributes component) and carried through
// verbatim; MjmlVisualEditor injects it into the canvas so styles still render.
export const placeholderSection = (label: string) =>
  `<mj-section css-class="${PLACEHOLDER_CLASS}" background-color="#F1F5F9" border="2px dashed #94A3B8">` +
  `<mj-column><mj-text align="center" color="#64748B" font-size="14px">${label}</mj-text></mj-column>` +
  `</mj-section>`;

export const toEditable = (body: string, label: string) =>
  body.replace(CONTENT_PLACEHOLDER, () => placeholderSection(label));

export const toStorable = (editedDoc: string, head: string) =>
  editedDoc
    .replace(
      new RegExp(`<mj-section[^>]*css-class="[^"]*${PLACEHOLDER_CLASS}[^"]*"[\\s\\S]*?</mj-section>`),
      () => CONTENT_PLACEHOLDER,
    )
    // Tolerate attributes on the root tag (<mjml owa="desktop" lang="de">…) —
    // a literal '<mjml>' match would silently drop the head for such layouts.
    .replace(/<mjml([^>]*)>/, (_match, attrs) => `<mjml${attrs}>${head}`);

export function EmailLayoutPage() {
  const navigate = useNavigate();
  const basePath = '/settings/email';
  const { t, language } = useTranslations({ en, de });
  const { resolvedTheme } = useAppTheme();
  const toast = useToastMessage();

  const layout = useEmailLayoutControllerFindGlobal();

  // Same uncontrolled-canvas setup as the template editor: the canvas reads its
  // initial value once per seed and reports edits into a ref, so typing never
  // re-renders the page. Reseed (first load, reset, style changes) via editorSeed.
  const headRef = useRef('');
  const docRef = useRef<string | null>(null);
  // The layout as it was loaded, and what the page made of it. Taking the head out and putting it back moves
  // whitespace, so as long as neither part changed, the loaded layout is what a save sends.
  const loadedRef = useRef({ stored: '', head: '', doc: '' });
  const [editorSeed, setEditorSeed] = useState(0);
  const editorRef = useRef<MjmlVisualEditorHandle>(null);

  const seedFromStored = useCallback(
    (storedBody: string) => {
      const { head, body } = splitHead(storedBody);
      headRef.current = head;
      docRef.current = toEditable(body, t('placeholder.canvasLabel'));
      loadedRef.current = { stored: storedBody, head, doc: docRef.current };
      setEditorSeed((seed) => seed + 1);
    },
    [t],
  );

  useEffect(() => {
    if (layout.data && docRef.current === null) {
      seedFromStored(layout.data.body);
    }
  }, [layout.data, seedFromStored]);

  const handleDocChange = useCallback((mjml: string) => {
    docRef.current = mjml;
  }, []);

  const editorLanguage = useEditorLanguage(language, async () => editorRef.current?.flush());

  const queryClient = useQueryClient();
  // The canvas starts from what is cached, so without this a layout opened again would show, and save, the old one.
  const cacheStored = (stored: EmailLayoutResponseDto) => {
    queryClient.setQueryData(findGlobalEmailLayoutKey(), stored);
    queryClient.invalidateQueries({ queryKey: findGlobalEmailLayoutKey() });
  };
  const updateLayout = useEmailLayoutControllerUpdate(undefined, { onSuccess: cacheStored });
  // One save is the flush and the request: the ref keeps a second press from starting another.
  const saveInFlight = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const onSave = useCallback(async () => {
    if (saveInFlight.current) return;
    const setSaving = (saving: boolean) => {
      saveInFlight.current = saving;
      setIsSaving(saving);
    };
    setSaving(true);
    try {
      await editorRef.current?.flush();
    } catch {
      toast.error({ title: t('toast.saveError') });
      setSaving(false);
      return;
    }
    const loaded = loadedRef.current;
    const untouched = docRef.current === loaded.doc && headRef.current === loaded.head;
    const body = untouched ? loaded.stored : toStorable(docRef.current ?? '', headRef.current);
    if (!body.includes(CONTENT_PLACEHOLDER)) {
      toast.error({ title: t('toast.missingPlaceholder') });
      setSaving(false);
      return;
    }
    updateLayout.mutate(
      { body: { body } },
      {
        onSuccess: () => toast.success({ title: t('toast.saveSuccess') }),
        onError: (error) => {
          const responseBody = (error as { body?: { message?: string | string[] } })?.body;
          const message = Array.isArray(responseBody?.message) ? responseBody?.message[0] : responseBody?.message;
          toast.error({ title: t('toast.saveError'), description: message });
        },
        onSettled: () => setSaving(false),
      },
    );
  }, [updateLayout, toast, t]);

  const resetLayout = useResetLayoutToDefault(undefined, { onSuccess: cacheStored });
  const onResetConfirm = useCallback(async () => {
    try {
      const data = await resetLayout.mutateAsync(undefined);
      seedFromStored(data.body);
      toast.success({ title: t('toast.resetSuccess') });
    } catch (error) {
      toast.error({ title: t('toast.resetError') });
      throw error;
    }
  }, [resetLayout, seedFromStored, toast, t]);

  // The mj-head (global fonts/colors via mj-attributes, mj-style) has no visual
  // representation in the canvas, so it stays editable as code in a drawer.
  const [stylesOpen, setStylesOpen] = useState(false);
  const [headDraft, setHeadDraft] = useState('');
  const openStyles = useCallback(() => {
    setHeadDraft(headRef.current);
    setStylesOpen(true);
  }, []);
  const applyStyles = useCallback(async () => {
    // The styles reload the canvas from what it reported last.
    try {
      await editorRef.current?.flush();
    } catch {
      // Reloading now would lose what is being typed.
      toast.error({ title: t('toast.saveError') });
      return;
    }
    headRef.current = headDraft;
    setEditorSeed((seed) => seed + 1);
    setStylesOpen(false);
  }, [headDraft, toast, t]);

  const handleMonacoMount = useCallback<OnMount>((editor, monaco) => {
    if (!monaco.languages.getLanguages().some((l) => l.id === 'mjml')) {
      monaco.languages.register({ id: 'mjml', extensions: ['.mjml'], aliases: ['MJML', 'mjml'] });
    }
    const model = editor.getModel();
    if (model && model.getLanguageId() !== 'mjml') {
      monaco.editor.setModelLanguage(model, 'mjml');
    }
  }, []);

  return (
    <div className="h-full flex flex-col gap-3" data-cy="email-layout-page">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          onPress={() => navigate(basePath)}
          aria-label={t('actions.back')}
          data-cy="email-layout-back-button"
        >
          <ArrowLeft size={18} />
        </Button>
        <div className="flex flex-col min-w-0">
          <h1 className="text-base font-semibold whitespace-nowrap">{t('title')}</h1>
          <p className="text-xs text-default-500 truncate hidden sm:block">{t('subtitle')}</p>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <Button variant="ghost" size="sm" onPress={openStyles} data-cy="email-layout-styles-button">
            <Palette size={16} />
            <span className="hidden sm:inline">{t('actions.styles')}</span>
          </Button>
          <ConfirmableButton
            label={t('resetConfirm.confirm')}
            status="error"
            confirm={{
              title: t('resetConfirm.title'),
              message: t('resetConfirm.message'),
              cancelLabel: t('resetConfirm.cancel'),
            }}
            onConfirm={onResetConfirm}
            renderActivator={(open) => (
              <Button
                isIconOnly
                variant="ghost"
                size="sm"
                onPress={open}
                aria-label={t('actions.resetToDefault')}
                data-cy="email-layout-reset-button"
              >
                <RotateCcw size={16} />
              </Button>
            )}
          />
          <Button variant="primary" size="sm" onPress={onSave} isPending={isSaving} data-cy="email-layout-save-button">
            {t('actions.save')}
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 rounded-md overflow-hidden border border-default-200">
        {layout.isError && docRef.current === null ? (
          <div className="h-full flex flex-col items-center justify-center gap-3" data-cy="email-layout-load-error">
            <p className="text-sm text-danger">{t('error.loadFailed')}</p>
            <Button variant="ghost" size="sm" onPress={() => layout.refetch()}>
              {t('error.retry')}
            </Button>
          </div>
        ) : docRef.current === null || editorSeed === 0 ? (
          <div className="h-full flex items-center justify-center">
            <Spinner size="sm" />
          </div>
        ) : (
          <MjmlVisualEditor
            key={`${editorSeed}-${editorLanguage}`}
            ref={editorRef}
            initialValue={docRef.current}
            onChange={handleDocChange}
            language={editorLanguage}
            headMjml={headRef.current}
            lockClass={PLACEHOLDER_CLASS}
            exportFullDocument
          />
        )}
      </div>

      <StandardDrawer isOpen={stylesOpen} onOpenChange={setStylesOpen} dialogProps={{ className: 'md:max-w-4xl' }}>
        <DrawerHeader>
          <DrawerHeading className="text-lg font-semibold">{t('styles.title')}</DrawerHeading>
        </DrawerHeader>
        <DrawerBody>
          <div className="flex flex-col gap-3 h-full">
            <p className="text-sm text-default-500">{t('styles.description')}</p>
            <div className="h-[300px] md:h-[60vh]">
              <Editor
                theme={resolvedTheme === 'dark' ? 'vs-dark' : 'vs-light'}
                defaultLanguage="mjml"
                value={headDraft}
                onChange={(v) => setHeadDraft(v ?? '')}
                onMount={handleMonacoMount}
              />
            </div>
          </div>
        </DrawerBody>
        <DrawerFooter>
          <Button variant="ghost" onPress={() => setStylesOpen(false)}>
            {t('actions.cancel')}
          </Button>
          <Button variant="primary" onPress={applyStyles} data-cy="email-layout-styles-apply-button">
            {t('actions.apply')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
    </div>
  );
}

export default EmailLayoutPage;
