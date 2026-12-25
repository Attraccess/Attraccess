import { DateTimeLocaleProvider } from '../../../../../components/dateTimeLocaleProvider';
import { DateFieldValidity } from '../../../../../components/localeDateField';
import { Button, LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  Alert,
  AlertContent,
  AlertTitle,
  DatePicker,
  DateField,
  Calendar,
  FieldError,
  Label,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  Form,
  TextArea,
} from '@heroui/react';
import de from './de.json';
import en from './en.json';
import { MaintenanceReasonDisplay } from '../../../../../components/MaintenanceReasonDisplay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseAbsolute, type DateValue, type ZonedDateTime, toZoned } from '@internationalized/date';
import { CalendarIcon } from 'lucide-react';
import { useCreateMaintenance, useFindMaintenancesKey } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useNow } from '../../../../../hooks/useNow';

interface Props {
  resourceId: number;
  /** The maintenance was created. Not called once the form is gone. */
  onSaved: () => void;
}

/** Schedules one maintenance. Mount it anew for every opening of the drawer: it starts empty, at the current time. */
export function MaintenanceForm({ resourceId, onSaved }: Readonly<Props>) {
  const { t } = useTranslations({
    de,
    en,
  });

  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);

  const now = useNow();

  const timezoneOfBrowser = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [startTime, setStartTime] = useState<ZonedDateTime | null>(parseAbsolute(now.toISOString(), timezoneOfBrowser));
  const [endTime, setEndTime] = useState<ZonedDateTime | null>(null);
  const [reason, setReason] = useState<string>('');
  const [hasEndDate, setHasEndDate] = useState(false);
  const [startIncomplete, setStartIncomplete] = useState(false);
  const [endIncomplete, setEndIncomplete] = useState(false);

  const onHasEndDateChange = useCallback(
    (val: boolean) => {
      if (val) {
        setEndTime(parseAbsolute(now.toISOString(), timezoneOfBrowser));
      } else {
        setEndTime(null);
      }
      setHasEndDate(val);
    },
    [timezoneOfBrowser, now],
  );

  const dateValueToAbsoluteString = useCallback(
    (value: DateValue | null): string | null => {
      if (!value) return null;

      if ('toAbsoluteString' in value) {
        return value.toAbsoluteString();
      }
      const zonedValue = toZoned(value, timezoneOfBrowser);
      return zonedValue.toAbsoluteString();
    },
    [timezoneOfBrowser],
  );

  // A ref, not the pending state: Enter can submit again before the pending state is rendered.
  const inFlight = useRef(false);
  const toast = useToastMessage();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const {
    mutate: createMaintenanceMutation,
    isPending: isCreating,
    error,
  } = useCreateMaintenance(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [useFindMaintenancesKey],
      });
    },
    onError: (failure: Error) => {
      // The form shows it itself; once the drawer is closed, nothing else would tell that nothing was saved.
      if (!mounted.current) toast.error({ title: t('alert.error.title'), description: failure.message });
    },
  });

  const onSubmit = useCallback(() => {
    if (inFlight.current) return;
    const isValid = formRef.current?.reportValidity();
    if (!isValid || !startTime || startIncomplete || (hasEndDate && (!endTime || endIncomplete))) return;

    const startTimeStr = dateValueToAbsoluteString(startTime);
    const endTimeStr = hasEndDate ? dateValueToAbsoluteString(endTime) : null;
    if (!startTimeStr) return;

    inFlight.current = true;
    createMaintenanceMutation(
      {
        path: { resourceId },
        body: {
          startTime: startTimeStr,
          endTime: endTimeStr ?? undefined,
          reason,
        },
      },
      {
        // These two run only while this form is mounted, so a late answer cannot close a newer opening.
        onSuccess: onSaved,
        onSettled: () => {
          inFlight.current = false;
        },
      },
    );
  }, [
    createMaintenanceMutation,
    startTime,
    endTime,
    reason,
    resourceId,
    hasEndDate,
    dateValueToAbsoluteString,
    startIncomplete,
    endIncomplete,
    onSaved,
  ]);

  return (
    <>
      <DrawerHeader>
        <div className="flex items-center gap-2">
          <CalendarIcon className="w-5 h-5" />
          <DrawerHeading className="text-lg font-semibold">{t('title')}</DrawerHeading>
        </div>
      </DrawerHeader>

      <DrawerBody>
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          ref={formRef}
          className="flex flex-col gap-4"
        >
          <DateTimeLocaleProvider>
            <DatePicker
              value={startTime}
              isRequired
              hideTimeZone
              onChange={setStartTime}
              isInvalid={startIncomplete}
              validationBehavior="aria"
            >
              <Label>{t('inputs.startTime.label')}</Label>
              <DateField.Group>
                <DateField
                  className="contents"
                  aria-label={t('inputs.startTime.label')}
                  isInvalid={startIncomplete}
                  validationBehavior="aria"
                >
                  {({ state }) => (
                    <>
                      <DateFieldValidity
                        incomplete={state.segments.some((segment) => segment.isEditable && segment.isPlaceholder)}
                        invalid={!startTime}
                        onIncompleteChange={setStartIncomplete}
                      />

                      <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
                      <DateField.Suffix>
                        <DatePicker.Trigger>
                          <DatePicker.TriggerIndicator />
                        </DatePicker.Trigger>
                      </DateField.Suffix>
                    </>
                  )}
                </DateField>
              </DateField.Group>
              <FieldError>{t('inputs.incompleteDate')}</FieldError>
              <DatePicker.Popover>
                <Calendar aria-label={t('inputs.startTime.label')}>
                  <Calendar.Header>
                    <Calendar.YearPickerTrigger>
                      <Calendar.YearPickerTriggerHeading />
                      <Calendar.YearPickerTriggerIndicator />
                    </Calendar.YearPickerTrigger>
                    <Calendar.NavButton slot="previous" />
                    <Calendar.NavButton slot="next" />
                  </Calendar.Header>
                  <Calendar.Grid>
                    <Calendar.GridHeader>
                      {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
                    </Calendar.GridHeader>
                    <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
                  </Calendar.Grid>
                </Calendar>
              </DatePicker.Popover>
            </DatePicker>
          </DateTimeLocaleProvider>

          <LabeledSwitch isSelected={hasEndDate} onChange={onHasEndDateChange}>
            {t('inputs.hasEndDate.label')}
          </LabeledSwitch>
          {hasEndDate && (
            <DateTimeLocaleProvider>
              <DatePicker
                value={endTime}
                isRequired
                hideTimeZone
                onChange={setEndTime}
                isInvalid={endIncomplete}
                validationBehavior="aria"
              >
                <Label>{t('inputs.endTime.label')}</Label>
                <DateField.Group>
                  <DateField
                    className="contents"
                    aria-label={t('inputs.endTime.label')}
                    isInvalid={endIncomplete}
                    validationBehavior="aria"
                  >
                    {({ state }) => (
                      <>
                        <DateFieldValidity
                          incomplete={state.segments.some((segment) => segment.isEditable && segment.isPlaceholder)}
                          invalid={!endTime}
                          onIncompleteChange={setEndIncomplete}
                        />

                        <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
                        <DateField.Suffix>
                          <DatePicker.Trigger>
                            <DatePicker.TriggerIndicator />
                          </DatePicker.Trigger>
                        </DateField.Suffix>
                      </>
                    )}
                  </DateField>
                </DateField.Group>
                <FieldError>{t('inputs.incompleteDate')}</FieldError>
                <DatePicker.Popover>
                  <Calendar aria-label={t('inputs.endTime.label')}>
                    <Calendar.Header>
                      <Calendar.YearPickerTrigger>
                        <Calendar.YearPickerTriggerHeading />
                        <Calendar.YearPickerTriggerIndicator />
                      </Calendar.YearPickerTrigger>
                      <Calendar.NavButton slot="previous" />
                      <Calendar.NavButton slot="next" />
                    </Calendar.Header>
                    <Calendar.Grid>
                      <Calendar.GridHeader>
                        {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
                      </Calendar.GridHeader>
                      <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
                    </Calendar.Grid>
                  </Calendar>
                </DatePicker.Popover>
              </DatePicker>
            </DateTimeLocaleProvider>
          )}

          <div>
            <label className="text-sm font-medium text-foreground mb-1 block">{t('inputs.reason.label')}</label>
            {reason ? (
              <p className="text-sm text-default-500 mb-2">
                {t('inputs.reason.displayedToUsers')}: <MaintenanceReasonDisplay reason={reason} />
              </p>
            ) : null}
            <TextArea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={5}
              className="w-full min-h-32 resize-y"
            />
          </div>

          {error ? (
            <Alert status="danger">
              <AlertContent>
                <AlertTitle>{t('alert.error.title')}</AlertTitle>
              </AlertContent>
              {(error as Error).message}
            </Alert>
          ) : null}

          <button type="submit" hidden />
        </Form>
      </DrawerBody>

      <DrawerFooter>
        <Button
          variant="primary"
          onPress={onSubmit}
          type="submit"
          isPending={isCreating}
          isDisabled={startIncomplete || (hasEndDate && endIncomplete)}
        >
          {t('actions.save')}
        </Button>
      </DrawerFooter>
    </>
  );
}
