import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../components/select';
import { MAX_SESSION_HOURS } from './filterParams';
import de from './de.json';
import en from './en.json';

const ALL = 'all';

interface MoreFiltersProps {
  groups: { id: number; name: string }[] | undefined;
  groupId: number | undefined;
  onGroupChange: (groupId: number | undefined) => void;
  /** Which of the selected resources a group has is not known yet. */
  isGroupDisabled: boolean;
  maxHours: string | undefined;
  onMaxHoursChange: (hours: string | undefined) => void;
  hideNames: boolean;
  /** Undefined where there are no names of others to hide. */
  onHideNamesChange?: (hideNames: boolean) => void;
}

/** The resource group, the session length and whether names are hidden. */
export function MoreFilters(props: Readonly<MoreFiltersProps>) {
  const { t } = useTranslations({ de, en });
  const { groups, groupId } = props;
  const isKnownGroup = groupId === undefined || !!groups?.some((group) => group.id === groupId);

  return (
    <>
      <Select
        label={t('group.label')}
        value={groupId === undefined ? ALL : String(groupId)}
        onChange={(key) => props.onGroupChange(key === ALL ? undefined : Number(key))}
        isDisabled={props.isGroupDisabled}
        items={[
          { key: ALL, label: t('group.all') },
          ...(groups ?? []).map(({ id, name }) => ({ key: String(id), label: name, textValue: name })),
          ...(isKnownGroup
            ? []
            : // Before the groups are read nothing says whether the group exists.
              [{ key: String(groupId), label: groups ? t('group.unknown', { id: groupId }) : `#${groupId}` }]),
        ]}
        className="w-full"
        data-cy="statistics-group"
      />
      <Select
        label={t('maxHours.label')}
        value={props.maxHours ?? ALL}
        onChange={(key) => props.onMaxHoursChange(key === ALL ? undefined : key)}
        items={[
          { key: ALL, label: t('maxHours.all') },
          ...MAX_SESSION_HOURS.map((hours) => ({ key: hours, label: t('maxHours.upTo', { hours }) })),
        ]}
        className="w-full"
        data-cy="statistics-max-hours"
      />
      {props.onHideNamesChange && (
        <LabeledSwitch isSelected={props.hideNames} onChange={props.onHideNamesChange} data-cy="statistics-hide-names">
          {t('hideNames')}
        </LabeledSwitch>
      )}
    </>
  );
}
