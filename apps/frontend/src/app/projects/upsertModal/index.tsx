import {
  Form,
  TextField,
  Label,
  Input,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  TextArea,
  useOverlayState,
} from '@heroui/react';
import { Button, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ImageUpload } from '../../../components/imageUpload';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  Project,
  useCreateProject,
  useFindManyProjectsKey,
  useFindOneProject,
  UseFindOneProjectKeyFn,
  useUpdateProject,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import { filenameToUrl } from '../../../api';

interface Props {
  children: (onOpen: () => void) => React.ReactNode;
  projectId?: number;
}

export function UpsertProjectModal(props: Props) {
  const { children, projectId } = props;

  const { isOpen, open, setOpen, close } = useOverlayState();
  const { t, tExists } = useTranslations({
    en: {
      ...en,
      api: API_ERROR_TRANSLATIONS_EN,
    },
    de: {
      ...de,
      api: API_ERROR_TRANSLATIONS_DE,
    },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { data: existingProject } = useFindOneProject({ path: { id: projectId as number } }, undefined, {
    enabled: !!projectId,
  });

  const onSaveSuccess = useCallback(
    (project: Project, isCreate: boolean) => {
      toast.success({
        title: isCreate ? t('actions.create.success.title') : t('actions.update.success.title'),
        description: isCreate
          ? t('actions.create.success.description', { name: project.name })
          : t('actions.update.success.description', { name: project.name }),
      });
      queryClient.invalidateQueries({
        queryKey: [useFindManyProjectsKey],
      });
      queryClient.invalidateQueries({
        queryKey: UseFindOneProjectKeyFn({ path: { id: project.id } }),
      });
      close();
    },
    [t, queryClient, close, toast],
  );

  const onSaveError = useCallback(
    (error: ApiError) => {
      toast.apiError({
        error: error as ApiError,
        t,
        tExists,
        baseTranslationKey: 'api',
      });
    },
    [t, tExists, toast],
  );

  const { mutate: createProject, isPending: isCreating } = useCreateProject(undefined, {
    onSuccess: (project) => {
      onSaveSuccess(project, true);
    },
    onError: (error) => onSaveError(error as ApiError),
  });

  const { mutate: updateProject, isPending: isUpdating } = useUpdateProject(undefined, {
    onSuccess: (project) => {
      onSaveSuccess(project, false);
    },
    onError: (error) => onSaveError(error as ApiError),
  });

  const isSaving = useMemo(() => isCreating || isUpdating, [isCreating, isUpdating]);

  const [logo, setLogo] = useState<File | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (existingProject) {
      setName(existingProject.name);
      setDescription(existingProject.description ?? '');
    }
  }, [existingProject]);

  const formRef = useRef<HTMLFormElement>(null);
  // Remounts the form (and the image upload's own preview state) on every open.
  const [formKey, setFormKey] = useState(0);

  // Every open starts from the saved project, or empty when creating: nothing typed into an earlier, closed drawer.
  const openDrawer = useCallback(() => {
    setName(existingProject?.name ?? '');
    setDescription(existingProject?.description ?? '');
    setLogo(undefined);
    setFormKey((key) => key + 1);
    open();
  }, [existingProject, open]);

  const onSubmit = useCallback(() => {
    if (!formRef.current?.checkValidity()) {
      return;
    }

    if (projectId) {
      updateProject({
        path: { id: projectId },
        body: {
          name,
          description,
          logo: logo ?? undefined,
          deleteLogo: logo === null,
        },
      });
    } else {
      createProject({
        body: {
          name,
          description,
          logo: logo ?? undefined,
        },
      });
    }
  }, [formRef, name, description, logo, createProject, updateProject, projectId]);

  return (
    <>
      {children(openDrawer)}
      <StandardDrawer isOpen={isOpen} onOpenChange={setOpen}>
        <DrawerHeader>
          <DrawerHeading className="text-lg font-semibold">
            {projectId ? t('title.update') : t('title.create')}
          </DrawerHeading>
        </DrawerHeader>

        <DrawerBody>
          <Form
            key={formKey}
            ref={formRef}
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
            className="flex flex-col gap-4"
          >
            <TextField value={name} onChange={setName}>
              <Label>{t('inputs.name.label')}</Label>
              <Input name="name" />
            </TextField>
            <TextField value={description} onChange={setDescription}>
              <Label>{t('inputs.description.label')}</Label>
              <TextArea name="description" />
            </TextField>
            <ImageUpload
              id="project-logo-image-upload"
              label={t('inputs.logo.label')}
              onChange={setLogo}
              autoScale={{ maxWidth: 600, maxHeight: 600 }}
              currentImageUrl={existingProject?.logo ? filenameToUrl(existingProject.logo) : undefined}
            />
            <input type="submit" hidden />
          </Form>
        </DrawerBody>

        <DrawerFooter>
          <Button variant="primary" onPress={onSubmit} isPending={isSaving}>
            {projectId ? t('actions.update.label') : t('actions.create.label')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
    </>
  );
}
