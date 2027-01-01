import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ReactNode } from 'react';
import { FilterPopover } from './FilterPopover';
import de from './de.json';
import en from './en.json';

interface WideFilterBarProps {
  periodText: string;
  periodLabel: string;
  isPeriodSet: boolean;
  isCustomPeriod: boolean;
  periodPanel: ReactNode;
  /** The buttons of the people and resource filters. */
  peopleFilter: ReactNode;
  resourceFilter: ReactNode;
  /** What is behind More, and how much of it is set. */
  morePanel: ReactNode;
  moreCount: number;
  hideNames: boolean;
  hiddenNamesMark: ReactNode;
  reset: ReactNode;
  savedViews: ReactNode;
}

/** The filter bar with a button for each filter. */
export function WideFilterBar(props: Readonly<WideFilterBarProps>) {
  const { t } = useTranslations({ de, en });
  const { moreCount } = props;
  const moreText = moreCount > 0 ? t('moreCount', { count: moreCount }) : t('more');

  return (
    <div className="flex min-w-0 items-center gap-2" data-cy="statistics-filter-bar">
      <FilterPopover
        label={props.periodLabel}
        isSet={props.isPeriodSet}
        // A custom range shows its days.
        isRigid={props.isCustomPeriod}
        panel={props.periodPanel}
        data-cy="statistics-period-button"
      >
        <span className="truncate">{props.periodText}</span>
      </FilterPopover>
      {props.peopleFilter}
      {props.resourceFilter}
      <FilterPopover
        label={props.hideNames ? `${moreText}, ${t('namesHidden')}` : moreText}
        isSet={moreCount > 0}
        isRigid
        panel={<div className="flex w-64 flex-col gap-4">{props.morePanel}</div>}
        data-cy="statistics-more-button"
      >
        <span className="whitespace-nowrap">{moreText}</span>
        {props.hiddenNamesMark}
      </FilterPopover>
      {props.reset}
      <div className="ml-auto flex min-w-0 shrink-0">{props.savedViews}</div>
    </div>
  );
}
