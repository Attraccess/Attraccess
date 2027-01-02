import {
  EmailTemplateType,
  UseEmailTemplateControllerFindOneKeyFn as findOneEmailTemplateKey,
  type EmailTemplate,
  type ListedEmailTemplateDto,
  useEmailTemplateControllerFindOne as useFindOneEmailTemplate,
  useEmailTemplateControllerUpdate as useUpdateEmailTemplate,
  useEmailTemplateControllerResetToDefault as useResetTemplateToDefault,
  useEmailLayoutControllerFindGlobal as useFindGlobalEmailLayout,
} from '@attraccess/react-query-client';
import {
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownTrigger,
  Spinner,
  Skeleton,
  Chip,
} from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Braces, Languages, RotateCcw } from 'lucide-react';
import { buttonVariants } from '@heroui/styles';
import { MjmlVisualEditor, type MjmlVisualEditorHandle } from './MjmlVisualEditor';
import { TranslationsSection } from './TranslationsSection';
import { useEditorLanguage } from './useEditorLanguage';
import { CHROME_CLASS, extractTemplateFragment, splitHead, wrapInLayoutChrome } from './mjmlLayout';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, ConfirmableButton, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import * as enTranslationsFile from './en.json';
import * as deTranslationsFile from './de.json';

export function EditEmailTemplatePage() {
  const navigate = useNavigate();
  const basePath = '/settings/email';
  const { t, language } = useTranslations({ en: enTranslationsFile, de: deTranslationsFile });
  const { type: templateType } = useParams<{ type: EmailTemplateType }>();
  const toast = useToastMessage();

  const template = useFindOneEmailTemplate({ path: { type: templateType as EmailTemplateType } }, undefined, {
    enabled: !!templateType,
  });
  const layout = useFindGlobalEmailLayout();

  // The GrapesJS canvas is uncontrolled: it reads its initial value once on
  // mount and reports edits into a ref, so typing never re-renders this page
  // and background refetches never clobber unsaved work. `editorSeed` only
  // changes when we deliberately want a fresh canvas (first load, reset).
  //
  // The canvas shows the template wrapped in the global layout: the layout's
  // chrome (header/footer) is rendered locked around the editable content and
  // stripped again on save; the layout's mj-head is injected into the canvas
  // rendering so global styles apply. If the layout is unavailable or shaped
  // unexpectedly, the editor falls back to plain fragment editing.
  const [subject, setSubject] = useState('');
  const bodyRef = useRef('');
  const initialBodyRef = useRef<string | null>(null);
  const headMjmlRef = useRef('');
  const isWrappedRef = useRef(false);
  const layoutBodyRef = useRef('');
  // The template as it was loaded, and what the canvas was seeded with for it. Wrapping rewrites markup (`<br />` to
  // `<br/>`), so as long as the canvas reported no change the loaded template counts, not what is left after unwrapping.
  const loadedRef = useRef({ fragment: '', seed: '' });
  const [editorSeed, setEditorSeed] = useState(0);
  const editorRef = useRef<MjmlVisualEditorHandle>(null);

  const seedEditor = useCallback((fragment: string) => {
    const { head, body: layoutBody } = splitHead(layoutBodyRef.current);
    const wrapped = layoutBody ? wrapInLayoutChrome(layoutBody, fragment) : null;
    headMjmlRef.current = wrapped ? head : '';
    isWrappedRef.current = wrapped !== null;
    initialBodyRef.current = wrapped ?? fragment;
    bodyRef.current = wrapped ?? fragment;
    loadedRef.current = { fragment, seed: bodyRef.current };
    setEditorSeed((seed) => seed + 1);
  }, []);

  const layoutSettled = layout.isSuccess || layout.isError;
  useEffect(() => {
    if (template.data && layoutSettled && initialBodyRef.current === null) {
      layoutBodyRef.current = layout.data?.body ?? '';
      setSubject(template.data.subject);
      seedEditor(template.data.body);
    }
  }, [template.data, layoutSettled, layout.data, seedEditor]);

  /** The template as shown in the canvas, or null when it cannot be taken out of the layout around it. */
  const readFragment = useCallback((): string | null => {
    if (bodyRef.current === loadedRef.current.seed) return loadedRef.current.fragment;
    return isWrappedRef.current ? extractTemplateFragment(bodyRef.current) : bodyRef.current;
  }, []);

  const handleBodyChange = useCallback((mjml: string) => {
    bodyRef.current = mjml;
  }, []);

  const editorLanguage = useEditorLanguage(language, async () => {
    await editorRef.current?.flush();
    // Before the first seed there is no canvas to carry over, and the null still has to ask for that seed.
    if (initialBodyRef.current !== null) initialBodyRef.current = bodyRef.current;
  });

  const queryClient = useQueryClient();
  // The canvas starts from what is cached, so without this a template opened again would show, and save, the old one.
  const cacheStored = (stored: EmailTemplate, { path }: { path: { type: string } }) => {
    const queryKey = findOneEmailTemplateKey({ path: { type: path.type as EmailTemplateType } });
    // The answer lacks which plugin the template is from.
    queryClient.setQueryData<ListedEmailTemplateDto>(queryKey, (current) => current && { ...current, ...stored });
    queryClient.invalidateQueries({ queryKey });
  };
  const updateTemplate = useUpdateEmailTemplate(undefined, { onSuccess: cacheStored });
  // One save is the flush and the request: the ref keeps a second press from starting another.
  const saveInFlight = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const onSave = useCallback(async () => {
    if (!templateType || saveInFlight.current) return;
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
    const body = readFragment();
    if (body === null) {
      toast.error({ title: t('toast.saveError'), description: t('toast.extractError') });
      setSaving(false);
      return;
    }
    updateTemplate.mutate(
      { path: { type: templateType }, body: { subject, body } },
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
  }, [updateTemplate, subject, templateType, toast, t, readFragment]);

  const resetTemplate = useResetTemplateToDefault(undefined, { onSuccess: cacheStored });
  const onResetConfirm = useCallback(async () => {
    if (!templateType) return;
    try {
      const data = await resetTemplate.mutateAsync({ path: { type: templateType } });
      setSubject(data.subject);
      seedEditor(data.body);
      toast.success({ title: t('toast.resetSuccess') });
    } catch (error) {
      toast.error({ title: t('toast.resetError') });
      throw error;
    }
  }, [resetTemplate, templateType, seedEditor, toast, t]);

  const variables = template.data?.variables ?? [];
  // Core templates are named by the app's translations, a plugin's template by the label the plugin declared.
  // Plugin keys (`plugin.<plugin>.<id>`) have no app translation, so their title waits for the loaded label.
  const pluginInfo = template.data?.plugin;
  const isPluginTemplate = templateType?.startsWith('plugin.') ?? false;
  let templateTitle: string | null = null;
  if (pluginInfo) templateTitle = pluginInfo.label[language === 'de' ? 'de' : 'en'];
  else if (!isPluginTemplate) templateTitle = t('templateType.' + templateType);
  const copyVariable = useCallback(
    (name: string) => {
      const token = `{{${name}}}`;
      navigator.clipboard.writeText(token).then(
        () => toast.success({ title: t('variables.copied', { name: token }) }),
        () => toast.error({ title: t('variables.copyFailed', { name: token }) }),
      );
    },
    [t, toast],
  );

  // Snapshot taken when the drawer opens; extracting {{t}} keys on every
  // canvas edit would force the page re-renders the ref setup exists to avoid.
  const [translationsOpen, setTranslationsOpen] = useState(false);
  const [translationsContent, setTranslationsContent] = useState('');
  const openTranslations = useCallback(async () => {
    // Without the flush the drawer lists the keys of what the canvas reported last.
    await editorRef.current?.flush().catch(() => undefined);
    setTranslationsContent(subject + '\n' + (readFragment() ?? bodyRef.current));
    setTranslationsOpen(true);
  }, [subject, readFragment]);

  return (
    <div className="h-full flex flex-col gap-3" data-cy="edit-email-template-page">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          onPress={() => navigate(`${basePath}/templates`)}
          aria-label={t('actions.back')}
          data-cy="edit-email-template-back-button"
        >
          <ArrowLeft size={18} />
        </Button>
        {/* Plugin labels can be long; let the title wrap instead of pushing the page wider than a phone screen. */}
        {templateTitle === null ? (
          <Skeleton className="h-5 w-48 rounded-md" data-cy="edit-email-template-title-skeleton" />
        ) : (
          <h1 className="text-base font-semibold min-w-0 break-words">{templateTitle}</h1>
        )}
        {pluginInfo && (
          <Chip size="sm" variant="soft" data-cy="edit-email-template-plugin-chip">
            {t('pluginChip', { plugin: pluginInfo.name })}
          </Chip>
        )}

        {/* Subject is edited (and translated) in the translations drawer; it still round-trips through save via `subject` state. */}
        <div className="flex items-center gap-2 ml-auto">
          {variables.length > 0 && (
            <Dropdown>
              <DropdownTrigger
                className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} inline-flex items-center gap-2`}
                aria-label={t('variables.title')}
                data-cy="edit-email-template-variables-button"
              >
                <Braces size={16} />
                <span className="hidden sm:inline">{t('variables.title')}</span>
              </DropdownTrigger>
              <DropdownPopover>
                <DropdownMenu aria-label={t('variables.title')}>
                  {variables.map((name) => (
                    <DropdownItem key={name} id={name} onPress={() => copyVariable(name)}>
                      {`{{${name}}}`}
                    </DropdownItem>
                  ))}
                </DropdownMenu>
              </DropdownPopover>
            </Dropdown>
          )}
          <Button
            variant="ghost"
            size="sm"
            onPress={openTranslations}
            data-cy="edit-email-template-translations-button"
          >
            <Languages size={16} />
            <span className="hidden sm:inline">{t('actions.translations')}</span>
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
                data-cy="edit-email-template-reset-button"
              >
                <RotateCcw size={16} />
              </Button>
            )}
          />
          <Button
            variant="primary"
            size="sm"
            onPress={onSave}
            isPending={isSaving}
            // Nothing is loaded yet that could be saved; it would empty the stored template.
            isDisabled={editorSeed === 0}
            data-cy="edit-email-template-save-button"
          >
            {t('actions.save')}
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 rounded-md overflow-hidden border border-default-200">
        {initialBodyRef.current === null || editorSeed === 0 ? (
          <div className="h-full flex items-center justify-center">
            <Spinner size="sm" />
          </div>
        ) : (
          <MjmlVisualEditor
            key={`${editorSeed}-${editorLanguage}`}
            ref={editorRef}
            initialValue={initialBodyRef.current}
            onChange={handleBodyChange}
            language={editorLanguage}
            headMjml={headMjmlRef.current || undefined}
            lockClass={isWrappedRef.current ? CHROME_CLASS : undefined}
            exportFullDocument={isWrappedRef.current}
          />
        )}
      </div>

      <StandardDrawer
        isOpen={translationsOpen}
        onOpenChange={setTranslationsOpen}
        dialogProps={{ className: 'md:max-w-4xl' }}
      >
        <DrawerHeader>
          <DrawerHeading className="text-lg font-semibold">{t('sections.translations')}</DrawerHeading>
        </DrawerHeader>
        <DrawerBody>
          {templateType && (
            <TranslationsSection templateType={templateType as EmailTemplateType} liveContent={translationsContent} />
          )}
        </DrawerBody>
        <DrawerFooter>
          <Button onPress={() => setTranslationsOpen(false)}>{t('actions.close')}</Button>
        </DrawerFooter>
      </StandardDrawer>
    </div>
  );
}

export default EditEmailTemplatePage;
