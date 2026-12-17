import { Button, StatusAlert, StatusDialog, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { ModalBody, ModalFooter } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { createReservation, ReservationsApiError, type ReservationAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import { wantedAt, type WantedTime } from '../lib/bookingTime';
import { describeCode, describeError } from '../lib/errors';
import { useBookingOptions, useInvalidateReservations } from '../lib/queries';
import { takenTimeOf, type TakenTime } from '../lib/takenTime';
import type { BookingRules, Reservation, TimeSpan } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { CheckInRules } from '../overview/CheckInRules';
import { LoadError } from '../shared/LoadError';
import { TimezoneHint } from '../shared/TimezoneHint';
import { DayChoice } from './DayChoice';
import { DurationField } from './DurationField';
import { LimitReached } from './LimitReached';
import { MaintenanceWarning } from './MaintenanceWarning';
import { NoteField } from './NoteField';
import { SuggestionPicker } from './SuggestionPicker';
import { TakenTimeAlert } from './TakenTimeAlert';
import { TimePicker } from './TimePicker';
import { useChosenTime } from './useChosenTime';

interface Props {
  resourceId: number;
  rules: BookingRules;
  /** How many bookings may overlap. */
  slots?: number;
  onBooked: (reservation: Reservation) => void;
  onClose: () => void;
  /** What can be done with the own bookings listed when the limit is reached. */
  onAction: (action: ReservationAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
}

/**
 * Duration first, then the day, then one of the suggested free times of that day or a free choice on it. Lives only
 * while the dialog is open.
 */
export function BookingForm(props: Readonly<Props>) {
  const { resourceId, rules, slots, onBooked, onClose } = props;
  const { t } = useReservationsTranslations();
  const invalidate = useInvalidateReservations();
  const [duration, setDuration] = useState<number>();
  // No day is chosen for the person: until they choose one there are no suggestions and nothing to book.
  const [day, setDay] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<string | null>(null);
  // Set while the person chooses day and start themselves.
  const [wanted, setWanted] = useState<WantedTime | null>(null);
  const [note, setNote] = useState('');
  const [taken, setTaken] = useState<TakenTime | null>(null);
  const [error, setError] = useState<string | null>(null);
  const step = useRef<HTMLDivElement>(null);
  /** The button that switches the step goes away with it, so the step takes the keyboard focus. */
  const showStep = (next: WantedTime | null) => {
    setWanted(next);
    setTaken(null);
    step.current?.focus();
  };

  const query = useBookingOptions(resourceId, duration, day ?? undefined);
  const options = query.data;
  const format = useFormatters(options?.timezone);
  const durationMinutes = duration ?? options?.durationMinutes ?? 0;
  const chosen = useChosenTime({ resourceId, durationMinutes, wanted: options ? wanted : null });

  // The suggestions on screen still belong to the duration before while the new ones load.
  const suggestions = options?.suggestions ?? [];
  const suggestion =
    suggestions.find(({ startTime }) => startTime === suggested) ?? suggestions[options?.preselected ?? 0] ?? null;
  const span: TimeSpan | null = wanted ? chosen.span : day && !query.isPlaceholderData ? suggestion : null;

  const mutation = useMutation({
    mutationFn: (time: TimeSpan) =>
      createReservation({
        resourceId,
        startTime: time.startTime,
        durationMinutes: wanted && chosen.day ? chosen.day.durationMinutes : durationMinutes,
        note: note.trim() || undefined,
      }),
    onSuccess: (reservation) => {
      // First close: with this booking counted, the fresh options may say "limit reached" in the open form.
      onBooked(reservation);
      onClose();
      void invalidate();
    },
    onError: (failure, time) => {
      const nowTaken = takenTimeOf(failure, time);
      setTaken(nowTaken);
      if (nowTaken?.nearest && options) setWanted(wantedAt(nowTaken.nearest.startTime, options.timezone));
      // The limit needs no dialog: the fresh options replace the form with the person's bookings.
      const atLimit = failure instanceof ReservationsApiError && failure.code === 'USER_BOOKING_LIMIT';
      if (!nowTaken && !atLimit) setError(describeError(failure, t, { slots }));
      void invalidate();
    },
  });

  const body = () => {
    if (!options) {
      return query.isError ? (
        <LoadError title={t('booking.loadFailed')} error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <TableDataLoadingIndicator label={t('common.loading')} />
      );
    }
    if (options.canBook.reason === 'USER_BOOKING_LIMIT') {
      return (
        <LimitReached
          bookings={options.ownBookings}
          timezone={options.timezone}
          onAction={props.onAction}
          onChange={props.onChange}
        />
      );
    }
    if (!options.canBook.allowed) {
      return (
        <StatusAlert status="warning">
          {options.canBook.reason ? describeCode(options.canBook.reason, t) : t('card.cannotBook')}
        </StatusAlert>
      );
    }
    return (
      <>
        <TimezoneHint timezone={options.timezone} />
        {taken && <TakenTimeAlert taken={taken} timezone={options.timezone} slots={slots} />}
        <DurationField
          presets={options.presetMinutes}
          limits={options}
          value={durationMinutes}
          onChange={(minutes) => {
            setDuration(minutes);
            setSuggested(null);
            setTaken(null);
          }}
        />
        {!wanted && (
          <DayChoice
            resourceId={resourceId}
            durationMinutes={durationMinutes}
            timezone={options.timezone}
            today={options.today}
            lastDay={options.lastDay}
            value={day}
            onSelect={(date) => {
              setDay(date);
              setSuggested(null);
              setTaken(null);
            }}
          />
        )}
        <div
          ref={step}
          role="group"
          aria-label={t('booking.when')}
          tabIndex={-1}
          className="rv:flex rv:flex-col rv:gap-4 rv:outline-none"
          data-cy="reservations-booking-step"
        >
          {wanted ? (
            <>
              <TimePicker
                resourceId={resourceId}
                durationMinutes={durationMinutes}
                timezone={options.timezone}
                today={options.today}
                lastDay={options.lastDay}
                wanted={wanted}
                chosen={chosen}
                span={span}
                onChange={(next) => {
                  setWanted(next);
                  setTaken(null);
                }}
              />
              <Button
                size="sm"
                variant="tertiary"
                className="rv:shrink-0"
                onPress={() => {
                  setDay(wanted.date);
                  setSuggested(null);
                  showStep(null);
                }}
                data-cy="reservations-booking-back-to-suggestions"
              >
                {t('booking.suggestedTimes')}
              </Button>
            </>
          ) : day === null ? (
            <p className="rv:text-sm rv:text-muted" data-cy="reservations-booking-choose-day">
              {t('booking.chooseDay')}
            </p>
          ) : (
            <div
              className={`rv:flex rv:flex-col rv:gap-3 ${query.isPlaceholderData ? 'rv:pointer-events-none rv:opacity-50' : ''}`}
              aria-busy={query.isPlaceholderData}
            >
              {suggestions.length > 0 ? (
                <>
                  <SuggestionPicker
                    suggestions={suggestions}
                    timezone={options.timezone}
                    day={day}
                    value={suggestion?.startTime ?? null}
                    onChange={setSuggested}
                    isDisabled={query.isPlaceholderData}
                  />
                  <Button
                    variant="secondary"
                    isDisabled={query.isPlaceholderData}
                    onPress={() => showStep(wantedAt((suggestion ?? suggestions[0]).startTime, options.timezone))}
                    data-cy="reservations-booking-other-time"
                  >
                    {t('booking.otherTimeOnDay')}
                  </Button>
                </>
              ) : (
                <StatusAlert status="warning" data-cy="reservations-booking-day-full">
                  {t('booking.dayFull', { duration: format.duration(durationMinutes) })}
                </StatusAlert>
              )}
            </div>
          )}
        </div>
        <MaintenanceWarning maintenance={options.maintenance} span={span} timezone={options.timezone} />
        <NoteField value={note} onChange={setNote} />
        {options.approvalRequired ? (
          <StatusAlert status="accent">{t('booking.approvalNeeded')}</StatusAlert>
        ) : (
          <p className="rv:text-sm rv:text-muted" data-cy="reservations-booking-instant">
            {t('booking.instantNote')}
          </p>
        )}
        <CheckInRules rules={rules} />
      </>
    );
  };

  const submitLabel = () => {
    const request = options?.approvalRequired ?? false;
    if (!span) return t(request ? 'booking.requestSubmit' : 'booking.submit');
    return t(request ? 'booking.requestSubmitAt' : 'booking.submitAt', { time: format.time(span.startTime) });
  };

  return (
    <>
      <ModalBody className="rv:flex rv:flex-col rv:gap-4 rv:p-1">{body()}</ModalBody>
      <ModalFooter className="rv:flex-wrap">
        <Button variant="tertiary" onPress={onClose}>
          {t(options && !options.canBook.allowed ? 'common.close' : 'common.cancel')}
        </Button>
        {options?.canBook.allowed !== false && (
          <Button
            variant="primary"
            isDisabled={!span}
            isPending={mutation.isPending}
            onPress={() => span && mutation.mutate(span)}
            data-cy="reservations-booking-submit"
          >
            {submitLabel()}
          </Button>
        )}
      </ModalFooter>
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('booking.failedTitle')}
        data-cy="reservations-booking-error"
      >
        {error ?? ''}
      </StatusDialog>
    </>
  );
}
