import { Button } from '@attraccess/plugins-frontend-ui';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useReservationsTranslations } from '../i18n';
import { ChoiceGroup } from '../shared/ChoiceGroup';
import { CALENDAR_VIEWS, shiftDate } from './calendarPeriod';
import type { CalendarParams } from './useCalendarParams';

interface Props {
  params: CalendarParams;
  title: string;
  today: string;
  isManager: boolean;
  /** Below `md` the layout choice is hidden: day and week show as a list there. */
  isPhone: boolean;
  onChange: (patch: Partial<CalendarParams>) => void;
}

/** Period navigation and the view, layout and (for managers) scope of the calendar. */
export function CalendarToolbar({ params, title, today, isManager, isPhone, onChange }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  return (
    <div className="rv:flex rv:flex-wrap rv:items-center rv:justify-between rv:gap-3">
      <div className="rv:flex rv:items-center rv:gap-2">
        <Button
          size="sm"
          variant="tertiary"
          isIconOnly
          aria-label={t(`calendar.previous.${params.view}`)}
          onPress={() => onChange({ date: shiftDate(params.view, params.date, -1) })}
          data-cy="reservations-calendar-previous"
        >
          <ChevronLeftIcon className="rv:size-4" />
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => onChange({ date: today })}
          data-cy="reservations-calendar-today"
        >
          {t('calendar.today')}
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          isIconOnly
          aria-label={t(`calendar.next.${params.view}`)}
          onPress={() => onChange({ date: shiftDate(params.view, params.date, 1) })}
          data-cy="reservations-calendar-next"
        >
          <ChevronRightIcon className="rv:size-4" />
        </Button>
        <h2 className="rv:text-base rv:font-semibold" aria-live="polite" data-cy="reservations-calendar-title">
          {title}
        </h2>
      </div>
      <div className="rv:flex rv:flex-wrap rv:items-center rv:gap-2">
        {isManager && (
          <ChoiceGroup
            aria-label={t('calendar.scope.label')}
            value={params.scope}
            options={[
              { key: 'mine', label: t('calendar.scope.mine') },
              { key: 'all', label: t('calendar.scope.all') },
            ]}
            onChange={(scope) => onChange({ scope })}
            data-cy="reservations-calendar-scope"
          />
        )}
        <ChoiceGroup
          aria-label={t('calendar.views.label')}
          value={params.view}
          options={CALENDAR_VIEWS.map((view) => ({ key: view, label: t(`calendar.views.${view}`) }))}
          onChange={(view) => onChange({ view })}
          data-cy="reservations-calendar-view"
        />
        {params.view !== 'month' && !isPhone && (
          <ChoiceGroup
            aria-label={t('calendar.layouts.label')}
            value={params.layout}
            options={[
              { key: 'rows', label: t('calendar.layouts.rows') },
              { key: 'single', label: t('calendar.layouts.single') },
            ]}
            onChange={(layout) => onChange({ layout })}
            data-cy="reservations-calendar-layout"
          />
        )}
      </div>
    </div>
  );
}
