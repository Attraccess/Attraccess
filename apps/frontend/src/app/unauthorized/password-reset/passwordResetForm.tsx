import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ApiError, useRequestPasswordReset } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { useToastMessage } from '../../../components/toastProvider';
import { Alert, AlertContent, AlertDescription, AlertTitle, FieldError, TextField, Label, Input } from '@heroui/react';
import { isValidEmail } from '../../../utils/email';
import { SignedOutLink } from '../SignedOutLink';
import { useReturnPath } from '../returnPath';
import { useSignInMemory } from '../signInMemory';

interface PasswordResetFormProps {
  /** Goes back in place, for the kiosk, which has no links out. Otherwise "Back to sign in" is a link. */
  onGoBack?: () => void;
}

/** An address typed here is in the sign-in field afterwards. A username there is left alone. */
function useCarriedEmail(): [string, (email: string) => void] {
  const [email, setEmail] = useState(() => {
    const identifier = useSignInMemory.getState().identifier.trim();
    return isValidEmail(identifier) ? identifier : '';
  });
  const latest = useRef(email);
  latest.current = email;

  // On leaving, by link or browser Back: not while typing, where half an address already looks like one.
  useEffect(
    () => () => {
      const typed = latest.current.trim();
      const { identifier, setIdentifier } = useSignInMemory.getState();
      if (isValidEmail(typed) && (!identifier.trim() || isValidEmail(identifier.trim()))) setIdentifier(typed);
    },
    [],
  );

  return [email, setEmail];
}

export function PasswordResetForm({ onGoBack }: Readonly<PasswordResetFormProps>) {
  const returnTo = useReturnPath();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });

  const [email, setEmail] = useCarriedEmail();
  const trimmed = email.trim();
  const isValid = isValidEmail(trimmed);
  // `isPending` only changes with the next render; a second Enter before that must not send another mail.
  const isSending = useRef(false);
  const [requestedFor, setRequestedFor] = useState('');
  // The address can be edited while the request runs: its answer must not show next to another one.
  const [sentTo, setSentTo] = useState<string | null>(null);

  const toast = useToastMessage();

  const { mutate: requestPasswordReset, isPending } = useRequestPasswordReset(undefined, {
    // Offline it has to fail and say so, not wait and send itself later.
    networkMode: 'always',
    onSettled: () => {
      isSending.current = false;
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
    onSuccess: () => setSentTo(requestedFor),
  });

  const submit = () => {
    if (!isValid || isSending.current) return;
    isSending.current = true;
    setRequestedFor(trimmed);
    setSentTo(null);
    requestPasswordReset({ body: { email: trimmed } });
  };

  const arrowRight = <ArrowRight className="group-hover:translate-x-1 transition-transform" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <p className="mt-2 text-muted">{t('lead')}</p>
      </div>

      {sentTo === trimmed && (
        <Alert status="success" role="status" data-cy="password-reset-form-success-alert">
          <AlertContent>
            <AlertTitle>{t('success.title')}</AlertTitle>
            <AlertDescription>{t('success.description')}</AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <TextField
        value={email}
        onChange={(value) => {
          setEmail(value);
          setSentTo(null);
        }}
        isInvalid={trimmed.length > 0 && !isValid}
        validationBehavior="aria"
      >
        <Label>{t('emailLabel')}</Label>
        <Input
          type="email"
          autoComplete="email"
          data-cy="password-reset-form-email-input"
          onKeyDown={(event) => {
            // The answer comes fast: a held key would request one mail after the other.
            if (event.key === 'Enter' && !event.repeat) submit();
          }}
        />
        <FieldError data-cy="password-reset-form-invalid-email-error">{t('invalidEmail')}</FieldError>
      </TextField>

      <Button
        variant="primary"
        onPress={submit}
        className="w-full"
        isPending={isPending}
        isDisabled={!isValid || isPending}
        data-cy="password-reset-form-submit-button"
      >
        {t('mainButton')}
        {arrowRight}
      </Button>

      <p className="text-center">
        {onGoBack ? (
          <SignedOutLink onPress={onGoBack} data-cy="password-reset-form-go-back-button">
            {t('goBackButton')}
          </SignedOutLink>
        ) : (
          <SignedOutLink to={returnTo} data-cy="password-reset-form-go-back-button">
            {t('goBackButton')}
          </SignedOutLink>
        )}
      </p>
    </div>
  );
}
