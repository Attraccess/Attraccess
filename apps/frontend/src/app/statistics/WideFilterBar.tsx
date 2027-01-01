import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ReactNode } from 'react';
import { FilterPopover } from './FilterPopover';
import de from './de.json';
import en from './en.json';

interface WideFilterBarProps {
  periodText: string;
  periodLabel: string;
  isPeriodSet: boolean;
  periodPanel: ReactNode;
  /** The buttons of the people and resource filters. */
  peopleFilter: ReactNode;
  resourceFilter: ReactNode;
  /** What is behind More, how much of it is set, and to what. */
  morePanel: ReactNode;
  moreCount: number;
  moreValues: string;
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
  const moreLabel = props.moreValues ? `${moreText}: ${props.moreValues}` : moreText;

  return (
    <div className="flex min-w-0 items-center gap-1.5" data-cy="statistics-filter-bar">
      <FilterPopover
        label={props.periodLabel}
        isSet={props.isPeriodSet}
        isRigid
        panel={props.periodPanel}
        data-cy="statistics-period-button"
      >
        <span className="whitespace-nowrap">{props.periodText}</span>
      </FilterPopover>
      {props.peopleFilter}
      {props.resourceFilter}
      <FilterPopover
        label={props.hideNames ? `${moreLabel}, ${t('namesHidden')}` : moreLabel}
        isSet={moreCount > 0}
        isRigid
        panel={<div className="flex w-64 flex-col gap-4">{props.morePanel}</div>}
        data-cy="statistics-more-button"
      >
        <span className="whitespace-nowrap">{moreText}</span>
        {props.hiddenNamesMark}
      </FilterPopover>
      {props.reset}
      {/* Gets the room the filters leave, and shows an icon where that is too little for a name. */}
      <div className="@container flex min-w-9 flex-1 justify-end">{props.savedViews}</div>
    </div>
  );
}
