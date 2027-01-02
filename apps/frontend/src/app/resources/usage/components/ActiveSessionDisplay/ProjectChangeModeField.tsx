import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { StatusAlert, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ProjectChangeMode,
  ProjectSwitchCharging,
  ResourceUsage,
  useGetResourceBillingConfiguration,
} from '@attraccess/react-query-client';
import en from './switchProject/en.json';
import de from './switchProject/de.json';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';

interface ProjectChangeModeFieldProps {
  resourceId: number;
  /** The running session the dialog changes. */
  usage: ResourceUsage;
  /** Name of the chosen project; `null` for "No project", `undefined` while nothing new is chosen. */
  targetProjectName: string | null | undefined;
  value: ProjectChangeMode;
  onChange: (value: ProjectChangeMode) => void;
  isDisabled: boolean;
}

/** The record of a continuation starts at the last split: the parts before it keep their projects. */
function wholeSessionText(usage: ResourceUsage) {
  if (!usage.previousUsageId) return 'whole';
  const isToday = new Date(usage.startTime).toDateString() === new Date().toDateString();
  return isToday ? 'wholeSinceSplit' : 'wholeSinceSplitOtherDay';
}

/** Whether the whole running session moves to the new project, or only what is used from now on. */
export function ProjectChangeModeField({
  resourceId,
  usage,
  targetProjectName,
  value,
  onChange,
  isDisabled,
}: Readonly<ProjectChangeModeFieldProps>) {
  // Project names are rendered as React text, which escapes them already.
  const { t } = useTranslations({ en, de }, { escapeValues: false });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const formatTime = useDateTimeFormatter({ showDate: false });
  const hasBilling = useModuleLicense('billing').status === 'licensed';
  const { data: billing } = useGetResourceBillingConfiguration({ path: { resourceId } }, undefined, {
    enabled: hasBilling,
  });
  const chargesNewSession =
    hasBilling && billing?.configuration.projectSwitchCharging === ProjectSwitchCharging.NEW_SESSION;

  // "No project" has a sentence of its own; before a choice the texts speak of "the new project".
  const toProject = targetProjectName === null ? 'noProject' : 'project';
  const target = targetProjectName ?? t('mode.newProject');
  // Without billing, a split bills nothing.
  const splitTexts = hasBilling ? 'split' : 'splitUnbilled';
  const splitUnassignedTexts = hasBilling ? 'splitUnassigned' : 'splitUnassignedUnbilled';
  const descriptions: Record<ProjectChangeMode, string> = {
    [ProjectChangeMode.WHOLE_SESSION]: t(`mode.descriptions.${wholeSessionText(usage)}.${toProject}`, {
      target,
      // Date and time apart: each language joins them with its own words.
      date: String(formatDate(usage.startTime)),
      time: String(formatTime(usage.startTime)),
    }),
    // A session without a project cannot be moved to "No project", so that sentence does not exist.
    [ProjectChangeMode.SPLIT]: usage.project
      ? t(`mode.descriptions.${splitTexts}.${toProject}`, { project: usage.project.name, target })
      : t(`mode.descriptions.${splitUnassignedTexts}.project`, { target }),
  };

  return (
    <div className="flex flex-col gap-2">
      <RadioGroup
        value={value}
        onChange={(next) => onChange(next as ProjectChangeMode)}
        isDisabled={isDisabled}
        data-cy="project-change-mode"
      >
        <Label>{t('mode.label')}</Label>
        {[ProjectChangeMode.WHOLE_SESSION, ProjectChangeMode.SPLIT].map((mode) => (
          <Radio key={mode} value={mode} data-cy={`project-change-mode-${mode}`}>
            <Radio.Content>
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>{t(`mode.options.${mode}`)}</Label>
            </Radio.Content>
            <Description>{descriptions[mode]}</Description>
          </Radio>
        ))}
      </RadioGroup>
      {value === ProjectChangeMode.SPLIT && chargesNewSession && (
        <StatusAlert status="default" title={t('mode.newSessionFee')} />
      )}
    </div>
  );
}
