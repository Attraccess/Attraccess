import { Button, StatusAlert, StatusDialog, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { ModalBody, ModalFooter } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { changeReservation, type ChangeReservationInput } from '../api';
import { useReservationsTranslations } from '../i18n';
import { isInside, isSameSpan, minutesOf, spanFrom, wantedAt, type WantedTime } from '../lib/bookingTime';
import { describeError } from '../lib/errors';
import { useBookingOptions, useInvalidateReservations } from '../lib/queries';
import { takenTimeOf, type TakenTime } from '../lib/takenTime';
import type { BookingOptions, Reservation, TimeSpan } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { LoadError } from '../shared/LoadError';
import { TimezoneHint } from '../shared/TimezoneHint';
import { DayTimeline } from './DayTimeline';
import { DurationField } from './DurationField';
import { EndTimeField } from './EndTimeField';
import { NoteField } from './NoteField';
import { TakenTimeAlert } from './TakenTimeAlert';
import { TimePicker } from './TimePicker';
import { useChosenTime } from './useChosenTime';

/** What became of a change. */
export type ChangeOutcome = 'saved' | 'waiting' | 'stillPending' | 'noteSaved';

interface Props {
  reservation: Reservation;
  onChanged: (reservation: Reservation, outcome: ChangeOutcome) => void;
  onClose: () => void;
}

/** Loads what the form needs to know about the resource, then shows it. */
export function ChangeBookingForm(props: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const query = useBookingOptions(props.reservation.resourceId);
  if (query.data) return <LoadedForm {...props} options={query.data} />;
  return (
    <ModalBody className="rv:p-1">
      {query.isError ? (
        <LoadError title={t('booking.loadFailed')} error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <TableDataLoadingIndicator label={t('common.loading')} />
      )}
    </ModalBody>
  );
}

function LoadedForm(props: Readonly<Props & { options: BookingOptions }>) {
  const { reservation, options, onChanged, onClose } = props;
  const { t } = useReservationsTranslations();
  const { timezone } = options;
  const format = useFormatters(timezone);
  const invalidate = useInvalidateReservations();
  const { resourceId, id: reservationId, endOnly } = reservation;

  // An open request is what the person wants, so the form starts from its time.
  const [initial] = useState<TimeSpan>(() => reservation.change ?? reservation);
  const [durationMinutes, setDurationMinutes] = useState(() => minutesOf(initial));
  const [wanted, setWanted] = useState<WantedTime>(() => wantedAt(initial.startTime, timezone));
  // Until somebody picks a time the form keeps the one it started with, even if today's rules would not offer it.
  const [touched, setTouched] = useState(false);
  const [note, setNote] = useState(reservation.note ?? '');
  const [taken, setTaken] = useState<TakenTime | null>(null);
  const [error, setError] = useState<string | null>(null);

  const chosen = useChosenTime({ resourceId, reservationId, durationMinutes, wanted });
  const span = !touched ? initial : endOnly ? spanFrom(reservation.startTime, durationMinutes) : chosen.span;
  const timeChanged = span !== null && !isSameSpan(span, initial);
  const noteChanged = note.trim() !== (reservation.note ?? '');
  const waits =
    timeChanged &&
    options.approvalRequired &&
    reservation.mine &&
    reservation.status === 'confirmed' &&
    !isInside(span, reservation);

  const mutation = useMutation({
    mutationFn: (time: TimeSpan) => {
      const input: ChangeReservationInput = {};
      if (timeChanged) input.durationMinutes = minutesOf(time);
      if (timeChanged && !endOnly) input.startTime = time.startTime;
      if (noteChanged) input.note = note.trim();
      return changeReservation(reservationId, input);
    },
    onSuccess: async (changed) => {
      await invalidate();
      onChanged(changed, outcomeOf(changed, timeChanged));
      onClose();
    },
    onError: (failure, time) => {
      const nowTaken = takenTimeOf(failure, time);
      setTaken(nowTaken);
      if (nowTaken?.nearest && !endOnly) setWanted(wantedAt(nowTaken.nearest.startTime, timezone));
      if (nowTaken?.nearest && endOnly) setDurationMinutes(minutesOf(nowTaken.nearest));
      if (!nowTaken) setError(describeError(failure, t));
      void invalidate();
    },
  });

  const pickDuration = (minutes: number) => {
    setDurationMinutes(minutes);
    setTouched(true);
    setTaken(null);
  };

  return (
    <>
      <ModalBody className="rv:flex rv:flex-col rv:gap-4 rv:p-1">
        <TimezoneHint timezone={timezone} />
        <p className="rv:text-sm" data-cy="reservations-change-current">
          {t('change.currentTime', { range: format.span(reservation.startTime, reservation.endTime) })}
        </p>
        {taken && <TakenTimeAlert taken={taken} timezone={timezone} endOnly={endOnly} />}
        {endOnly ? (
          <>
            <p className="rv:text-sm rv:text-muted">{t('change.running')}</p>
            {chosen.day && <DayTimeline day={chosen.day} timezone={timezone} span={span} current={reservation} />}
            <EndTimeField
              startTime={reservation.startTime}
              timezone={timezone}
              limits={options}
              currentMinutes={minutesOf(reservation)}
              longestMinutes={chosen.day?.longestMinutes ?? minutesOf(reservation)}
              value={durationMinutes}
              onChange={pickDuration}
            />
          </>
        ) : (
          <>
            <DurationField
              presets={options.presetMinutes}
              limits={options}
              value={durationMinutes}
              onChange={pickDuration}
            />
            <TimePicker
              resourceId={resourceId}
              reservationId={reservationId}
              durationMinutes={durationMinutes}
              timezone={timezone}
              today={options.today}
              lastDay={options.lastDay}
              wanted={wanted}
              chosen={chosen}
              span={span}
              current={reservation}
              onChange={(next) => {
                setWanted(next);
                setTouched(true);
                setTaken(null);
              }}
            />
          </>
        )}
        <NoteField value={note} onChange={setNote} />
        {waits && <StatusAlert status="accent">{t('change.approvalNeeded')}</StatusAlert>}
        {!reservation.mine && <StatusAlert status="accent">{t('change.byManager')}</StatusAlert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="tertiary" onPress={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          isDisabled={!span || (!timeChanged && !noteChanged) || mutation.isPending}
          isPending={mutation.isPending}
          onPress={() => span && mutation.mutate(span)}
          data-cy="reservations-change-submit"
        >
          {t(waits ? 'change.request' : timeChanged || !noteChanged ? 'change.save' : 'common.save')}
        </Button>
      </ModalFooter>
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('change.failedTitle')}
        data-cy="reservations-change-error"
      >
        {error ?? ''}
      </StatusDialog>
    </>
  );
}

function outcomeOf(changed: Reservation, timeChanged: boolean): ChangeOutcome {
  if (!timeChanged) return 'noteSaved';
  if (changed.change) return 'waiting';
  return changed.status === 'pending' ? 'stillPending' : 'saved';
}
