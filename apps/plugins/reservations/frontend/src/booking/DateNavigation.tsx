import { Button } from '@attraccess/plugins-frontend-ui';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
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

type Target = 'onPrevious' | 'onNext' | 'onToday';

/** Back, what is shown, forward and Today: the same row on the day, the calendar and the month picker. */
export function DateNavigation(props: Readonly<Props>) {
  const { previousLabel, nextLabel, onPrevious, onNext, onToday, children } = props;
  const { t } = useReservationsTranslations();
  const row = useRef<HTMLDivElement>(null);
  const pressed = useRef<Target | null>(null);

  // A disabled button loses the keyboard focus, so at the end of the way it moves on to what is shown.
  useEffect(() => {
    if (!pressed.current || props[pressed.current]) return;
    pressed.current = null;
    const focused = document.activeElement;
    if (focused !== document.body && !row.current?.contains(focused)) return;
    const shown = row.current?.querySelector<HTMLElement>('[data-shown] button');
    (shown ?? row.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
  });

  const press = (target: Target) => () => {
    pressed.current = target;
    props[target]?.();
  };

  return (
    <div ref={row} className="rv:flex rv:flex-wrap rv:items-center rv:justify-end rv:gap-1">
      <Button
        size="sm"
        variant="tertiary"
        isIconOnly
        aria-label={previousLabel}
        isDisabled={!onPrevious}
        onPress={press('onPrevious')}
      >
        <ChevronLeftIcon className="rv:size-4" />
      </Button>
      <div className="rv:flex rv:min-w-0 rv:grow rv:justify-center" data-shown>
        {children}
      </div>
      <Button
        size="sm"
        variant="tertiary"
        isIconOnly
        aria-label={nextLabel}
        isDisabled={!onNext}
        onPress={press('onNext')}
      >
        <ChevronRightIcon className="rv:size-4" />
      </Button>
      <Button size="sm" variant="tertiary" isDisabled={!onToday} onPress={press('onToday')}>
        {t('booking.today')}
      </Button>
    </div>
  );
}
