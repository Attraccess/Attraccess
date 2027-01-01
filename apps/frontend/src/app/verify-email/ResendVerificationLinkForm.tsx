import { useState } from 'react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Alert, AlertContent, AlertDescription, AlertTitle, Input, Label, TextField } from '@heroui/react';
import { useResendVerificationEmail } from '@attraccess/react-query-client';
import { isValidEmail } from '../../utils/email';
import { LinkProblemAlert } from '../unauthorized/link-page/LinkProblemAlert';
import en from './en.json';
import de from './de.json';

/** Sends a new confirmation link, with the same answer for every address. */
export function ResendVerificationLinkForm({ initialEmail }: Readonly<{ initialEmail: string }>) {
  const { t } = useTranslations({ en, de });
  const [email, setEmail] = useState(initialEmail);
  const resend = useResendVerificationEmail();
  const trimmed = email.trim();

  if (resend.isSuccess) {
    return (
      <Alert status="success" role="status" data-testid="resend-success-alert">
        <AlertContent>
          <AlertTitle>{t('resend.successTitle')}</AlertTitle>
          <AlertDescription>{t('resend.successMessage')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <TextField
        value={email}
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
        variant="secondary"
        className="w-full"
        onPress={() => resend.mutate({ body: { email: trimmed } })}
        isPending={resend.isPending}
        isDisabled={!isValidEmail(trimmed) || resend.isPending}
        data-testid="resend-verification-button"
      >
        {t('resend.button')}
      </Button>
    </div>
  );
}
