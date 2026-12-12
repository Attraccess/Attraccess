import { Button } from '@attraccess/plugins-frontend-ui';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useReservationsTranslations } from '../i18n';

interface Props {
  previousLabel: string;
  nextLabel: string;
  /** Left out where there is nothing to go to: the button is disabled. */
  onPrevious?: () => void;
  onNext?: () => void;
  onToday?: () => void;
  /** What the arrows move through. */
  children: ReactNode;
}

/** Back, what is shown, forward and Today: the same row on the day, the calendar and the month picker. */
export function DateNavigation(props: Readonly<Props>) {
  const { previousLabel, nextLabel, onPrevious, onNext, onToday, children } = props;
  const { t } = useReservationsTranslations();
  return (
    <div className="rv:flex rv:items-center rv:gap-1">
      <Button
        size="sm"
        variant="tertiary"
        isIconOnly
        aria-label={previousLabel}
        isDisabled={!onPrevious}
        onPress={onPrevious}
      >
        <ChevronLeftIcon className="rv:size-4" />
      </Button>
      <div className="rv:flex rv:min-w-0 rv:flex-1 rv:justify-center">{children}</div>
      <Button size="sm" variant="tertiary" isIconOnly aria-label={nextLabel} isDisabled={!onNext} onPress={onNext}>
        <ChevronRightIcon className="rv:size-4" />
      </Button>
      <Button size="sm" variant="tertiary" isDisabled={!onToday} onPress={onToday}>
        {t('booking.today')}
      </Button>
    </div>
  );
}
