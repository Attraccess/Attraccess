import { useEffect, useRef, useState } from 'react';
import { ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, StandardModal, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  FormSubmissionRequestDto,
  ProjectChangeMode,
  ResourceUsage,
  useFindManyProjects,
} from '@attraccess/react-query-client';
import { ProjectsSelect } from '../../../../../components/projectsSelect';
import { useResourceFormsSubmission } from '../../../forms/hooks/useResourceFormsSubmission';
import { useSwitchSessionProject } from './useSwitchSessionProject';
import { useSessionEndedNotice } from './useSessionEndedNotice';
import { ProjectListStatus } from './ProjectListStatus';
import { ProjectChangeModeField } from './ProjectChangeModeField';
import en from './switchProject/en.json';
import de from './switchProject/de.json';

interface SwitchProjectDialogProps {
  resourceId: number;
  usage: ResourceUsage;
  onClose: () => void;
}

/** The forms each way of changing the project asks for. */
const FORM_ACTION = {
  [ProjectChangeMode.WHOLE_SESSION]: 'project-reassign',
  [ProjectChangeMode.SPLIT]: 'project-switch',
} as const;

/** The name of the chosen project, `null` for "No project", `undefined` while the list does not have it. */
function projectName(projectId: number | null, projects: ReadonlyArray<{ id: number; name: string }> | undefined) {
  if (projectId === null) return null;
  return projects?.find((project) => project.id === projectId)?.name;
}

/**
 * Picks the new project of the running session ("No project" is a choice of its own) and whether the whole session
 * moves there or is split at this moment.
 */
export function SwitchProjectDialog({ resourceId, usage, onClose }: Readonly<SwitchProjectDialogProps>) {
  const { t } = useTranslations({ en, de });
  // The session the dialog was opened for; `usage` follows whichever record runs now.
  const [openedFor] = useState(usage);
  const currentProjectId = openedFor.project?.id ?? null;
  // Undefined until something is picked.
  const [selected, setSelected] = useState<number | null | undefined>(undefined);
  const [mode, setMode] = useState<ProjectChangeMode>(ProjectChangeMode.WHOLE_SESSION);
  const { requestForms, modal: formsModal, clearFormsDraft } = useResourceFormsSubmission(resourceId);
  const [isCollectingForms, setIsCollectingForms] = useState(false);
  const switchProject = useSwitchSessionProject(resourceId, () => {
    clearFormsDraft();
    onClose();
  });
  useSessionEndedNotice(resourceId, openedFor.userId);
  // A switch cannot be taken back, so the dialog stays until its outcome is known.
  const isBusy = switchProject.isPending || isCollectingForms;
  const hasChanged = usage.id !== openedFor.id || (usage.project?.id ?? null) !== currentProjectId;
  // Read again after the forms, which can stay open for any length of time.
  const hasChangedRef = useRef(hasChanged);
  hasChangedRef.current = hasChanged;
  // Not while the request runs: the live update of this dialog's own switch can arrive before its answer.
  const isReplaced = !switchProject.isPending && hasChanged;

  // The warning disables the confirm button, which drops the focus it holds to the page, out of reach of Escape.
  // Not while busy: the forms are on top then, and Cancel cannot take the focus.
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isReplaced && !isBusy) cancelRef.current?.focus();
  }, [isReplaced, isBusy]);

  // The current project is not offered; nothing else is a switch either.
  const unchanged = selected === undefined || selected === currentProjectId;
  // The list the select shows, from the same cache.
  const { data: projects } = useFindManyProjects({ query: {} });
  const targetProjectName = unchanged ? undefined : projectName(selected, projects?.data);

  const confirm = async () => {
    if (unchanged) return;
    setIsCollectingForms(true);
    let formSubmissions: FormSubmissionRequestDto[];
    try {
      formSubmissions = await requestForms(FORM_ACTION[mode]);
    } catch (error) {
      if ((error as Error).message === 'user_cancelled_forms') return;
      switchProject.reportError(error);
      return;
    } finally {
      setIsCollectingForms(false);
    }
    // The dialog now shows that the session changed; the choice made for the old one no longer applies.
    if (hasChangedRef.current) return;
    switchProject.mutate({
      path: { resourceId },
      // Naming the session and its project keeps the change from overriding one made meanwhile: a split replaces
      // the session, a whole move only changes its project.
      body: { mode, usageId: openedFor.id, expectedProjectId: currentProjectId, projectId: selected, formSubmissions },
    });
  };

  return (
    <>
      <StandardModal
        isOpen
        onOpenChange={(open) => {
          if (!open && !isBusy) onClose();
        }}
        size="md"
      >
        <ModalHeader>
          <ModalHeading>{t('dialog.title')}</ModalHeading>
        </ModalHeader>
        <ModalBody className="flex flex-col gap-4">
          <p className="text-sm text-muted">{t('dialog.description')}</p>
          {isReplaced ? (
            <StatusAlert status="warning" title={t('dialog.replaced.title')}>
              {t('dialog.replaced.description')}
            </StatusAlert>
          ) : (
            <>
              <ProjectsSelect
                value={selected}
                onChange={(projectId) => setSelected(projectId ?? null)}
                label={t('dialog.select')}
                placeholder={t('dialog.placeholder')}
                includeUnassignedOption
                unassignedLabel={t('noProject')}
                isDisabled={isBusy}
                disabledKeys={[currentProjectId]}
              />
              <ProjectListStatus />
              <ProjectChangeModeField
                resourceId={resourceId}
                usage={openedFor}
                targetProjectName={targetProjectName}
                value={mode}
                onChange={setMode}
                isDisabled={isBusy}
              />
            </>
          )}
        </ModalBody>
        {/* Wraps on narrow phones: the German buttons do not fit next to each other at 360 px. */}
        <ModalFooter className="flex-wrap">
          <Button ref={cancelRef} variant="tertiary" isDisabled={isBusy} onPress={onClose}>
            {t('dialog.cancel')}
          </Button>
          <Button
            variant="primary"
            isDisabled={unchanged || isReplaced}
            isPending={isBusy}
            onPress={() => void confirm()}
            data-cy="switch-project-confirm"
          >
            {t(`dialog.confirm.${mode}`)}
          </Button>
        </ModalFooter>
      </StandardModal>
      {formsModal}
    </>
  );
}
