import { useEffect, useRef, useState } from 'react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Alert, AlertContent, AlertDescription, AlertTitle, Form, Input, Label, TextField } from '@heroui/react';
import { useResendVerificationEmail } from '@attraccess/react-query-client';
import { isValidEmail } from '../../utils/email';
import { LinkProblemAlert } from '../unauthorized/link-page/LinkProblemAlert';
import en from './en.json';
import de from './de.json';

/** Sends a new confirmation link, with the same answer for every address. */
export function ResendVerificationLinkForm({ initialEmail }: Readonly<{ initialEmail: string }>) {
  const { t } = useTranslations({ en, de });
  const [email, setEmail] = useState(initialEmail);
  // `isPending` only changes with the next render; a second Enter before that must not send another mail.
  const isSending = useRef(false);
  const resend = useResendVerificationEmail(undefined, {
    // Offline it has to fail and say so, not wait and send itself later.
    networkMode: 'always',
    onSettled: () => {
      isSending.current = false;
    },
  });
  const trimmed = email.trim();
  const canSend = isValidEmail(trimmed) && !resend.isPending;

  // The answer replaces the field and the button, which had the focus.
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    answer.current?.focus();
  }, [resend.isSuccess]);

  if (resend.isSuccess) {
    return (
      <div ref={answer} tabIndex={-1} className="outline-none">
        <Alert status="success" role="status" data-testid="resend-success-alert">
          <AlertContent>
            <AlertTitle>{t('resend.successTitle')}</AlertTitle>
            <AlertDescription>{t('resend.successMessage')}</AlertDescription>
          </AlertContent>
        </Alert>
      </div>
    );
  }

  return (
    <Form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend || isSending.current) return;
        isSending.current = true;
        resend.mutate({ body: { email: trimmed } });
      }}
    >
      <TextField
        value={email}
        // The answer belongs to the address that was sent.
        isReadOnly={resend.isPending}
        onChange={(value) => {
          setEmail(value);
          resend.reset();
        }}
      >
        <Label>{t('resend.emailLabel')}</Label>
        <Input type="email" autoComplete="email" data-testid="resend-email-input" />
      </TextField>
      {resend.error && <LinkProblemAlert error={resend.error as Error} />}
      <Button
        type="submit"
        variant="secondary"
        className="w-full"
        isPending={resend.isPending}
        isDisabled={!canSend}
        data-testid="resend-verification-button"
      >
        {t('resend.button')}
      </Button>
    </Form>
  );
}
