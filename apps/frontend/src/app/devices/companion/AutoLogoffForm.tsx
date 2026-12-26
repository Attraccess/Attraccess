import { COMPANION_AUTO_LOGOFF_SECONDS } from '@attraccess/application-models';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useRenameCompanionDevice } from '@attraccess/react-query-client';
import { Description, FieldError, Form, Label, NumberField, NumberFieldGroup, NumberFieldInput } from '@heroui/react';
import { useState } from 'react';
import { useToastMessage } from '../../../components/toastProvider';
import { deviceErrorText } from '../shared/deviceErrorText';
import { useCompanionTranslations } from './useCompanionTranslations';

const { min, max } = COMPANION_AUTO_LOGOFF_SECONDS;

interface AutoLogoffFormProps {
  id: number;
  /** The stored time, in seconds. */
  saved: number;
  /** Asks for the stored time again. */
  onSaved: () => void;
}

/** After how long without input the lock screen of the PC signs a person out. */
export function AutoLogoffForm({ id, saved, onSaved }: Readonly<AutoLogoffFormProps>) {
  const { t, language } = useCompanionTranslations();
  const toast = useToastMessage();
  // Null until it is edited: the field shows the stored time, also when that changes elsewhere.
  const [edited, setEdited] = useState<number | null>(null);
  // The time that was sent stays in the field until a new stored one arrives: until then it would show the old one.
  const [sent, setSent] = useState<{ seconds: number; before: number } | null>(null);
  if (sent && sent.before !== saved) {
    setSent(null);
    if (edited === sent.seconds) setEdited(null);
  }
  const { mutateAsync, isPending } = useRenameCompanionDevice();
  const seconds = edited ?? saved;
  const isValid = Number.isInteger(seconds) && seconds >= min && seconds <= max;

  const save = async () => {
    if (!isValid || isPending) return;
    try {
      await mutateAsync({ path: { id }, body: { autoLogoffSeconds: seconds } });
      setSent({ seconds, before: saved });
      toast.success({ title: t('settings.saved') });
      onSaved();
    } catch (error) {
      toast.error({
        title: t('settings.saveError'),
        description: deviceErrorText(error, t('settings.saveForbidden'), language),
      });
    }
  };

  return (
    <Form
      validationBehavior="aria"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="flex flex-col gap-4"
    >
      <NumberField
        variant="secondary"
        value={seconds}
        onChange={setEdited}
        minValue={min}
        maxValue={max}
        // Say that a time is out of range instead of silently saving the nearest allowed one.
        commitBehavior="validate"
        isInvalid={!isValid}
        // Not disabled: that takes the focus away, and the field then goes back to the number from before Enter.
        isReadOnly={isPending}
        // Fractions can be typed so that they are refused: without them the field drops the separator and 12.5 is 125.
        formatOptions={{ maximumFractionDigits: 10, useGrouping: false }}
        isRequired
        data-cy="companion-auto-logoff"
      >
        <Label>{t('settings.autoLogoff')}</Label>
        <NumberFieldGroup>
          <NumberFieldInput />
        </NumberFieldGroup>
        <Description>{t('settings.autoLogoffHint', { min, max })}</Description>
        <FieldError>{t('settings.autoLogoffError', { min, max })}</FieldError>
      </NumberField>
      {/* Not disabled for a refused time: the field takes over what is typed only when it loses focus, so the click on
          Save after correcting it would be lost. */}
      <Button
        variant="primary"
        type="submit"
        className="self-end"
        isPending={isPending}
        data-cy="companion-auto-logoff-save"
      >
        {t('settings.save')}
      </Button>
    </Form>
  );
}
