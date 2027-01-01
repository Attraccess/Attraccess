import { useRef, useState } from 'react';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { type UpdateSmtpSettingsDto, useSendFirstTimeSetupTestEmail } from '@attraccess/react-query-client';
import { isSetupClosedError } from '../../../../utils/apiError';
import { SmtpErrorAlert } from './SmtpErrorAlert';
import en from './en.json';
import de from './de.json';

/** One plain address, as strict as the API: no lists, names, empty parts or incomplete domains. */
const EMAIL_ADDRESS =
  /^[^\s@",;:<>()[\]\\.]+(\.[^\s@",;:<>()[\]\\.]+)*@([\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(\p{L}{2,}|xn--[a-z\d-]+)$/iu;

interface SmtpTestEmailProps {
  /** The values in the form, as "Next" would send them. */
  smtp: UpdateSmtpSettingsDto;
  /** Shows what is missing in the mail fields; false when something is. */
  validateSettings: () => boolean;
  /** False once something newer happened in the form. */
  showsResult: boolean;
  onSend: () => void;
  onSetupClosed?: () => void;
}

/** Sends a test email with the values in the form, before they are stored. */
export function SmtpTestEmail({
  smtp,
  validateSettings,
  showsResult,
  onSend,
  onSetupClosed,
}: Readonly<SmtpTestEmailProps>) {
  const { t, language } = useTranslations({ en, de });
  const input = useRef<HTMLInputElement>(null);
  const [recipient, setRecipient] = useState('');
  const [showsRecipientError, setShowsRecipientError] = useState(false);
  const { mutate, isPending, isSuccess, error, variables } = useSendFirstTimeSetupTestEmail(undefined, {
    onError(refusal) {
      if (isSetupClosedError(refusal)) onSetupClosed?.();
    },
  });

  const address = recipient.trim();
  const isRecipientValid = EMAIL_ADDRESS.test(address);
  // A result says something only about the values it was made with, also when it arrives after a change.
  const isCurrent =
    showsResult &&
    JSON.stringify([variables?.body.smtp, variables?.body.recipient]) === JSON.stringify([smtp, address]);

  const send = () => {
    if (isPending) return;
    setShowsRecipientError(!isRecipientValid);
    if (!validateSettings()) return;
    if (!isRecipientValid) {
      input.current?.focus();
      return;
    }
    onSend();
    mutate({ body: { smtp, recipient: address, language } });
  };

  return (
    <div className="flex flex-col gap-3">
      <TextField value={recipient} onChange={setRecipient} isInvalid={showsRecipientError && !isRecipientValid}>
        <Label>{t('test.recipient.label')}</Label>
        <Input
          ref={input}
          type="email"
          autoComplete="email"
          onKeyDown={(event) => {
            // Enter would submit the form around this field.
            if (event.key !== 'Enter') return;
            event.preventDefault();
            send();
          }}
        />
        <Description>{t('test.recipient.description')}</Description>
        <FieldError>{t('test.recipient.invalid')}</FieldError>
      </TextField>
      <Button variant="secondary" onPress={send} isPending={isPending} data-cy="setup-send-test-email">
        {isPending ? t('test.sending') : t('test.send')}
      </Button>
      {/* Always there: screen readers announce a change in a live region, not one that comes with its text. */}
      <div role="status" className="empty:-mt-3" data-cy="setup-test-email-result">
        {isCurrent && isSuccess && (
          <StatusAlert status="success" title={t('test.success.title')}>
            {t('test.success.description', { recipient: address })}
          </StatusAlert>
        )}
        {isCurrent && !!error && <SmtpErrorAlert error={error} />}
      </div>
    </div>
  );
}
