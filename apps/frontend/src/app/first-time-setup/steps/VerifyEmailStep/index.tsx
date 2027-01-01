import { useEffect, useRef } from 'react';
import { PencilIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Link } from '@heroui/react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

const SETUP_CLOSED = 'First-time setup is no longer available';

interface VerifyEmailStepProps {
  /** The address is confirmed, or the setup is recorded as done: signing in works. */
  isFinished: boolean;
  /** The step is the open one. */
  isActive: boolean;
  /** The wizard came here because the API refused a step: someone else created the administrator. */
  wasRefused: boolean;
  /** Without it the administrator can no longer be corrected. */
  onCorrectAdminDetails?: () => void;
}

export function VerifyEmailStep({
  isFinished,
  isActive,
  wasRefused,
  onCorrectAdminDetails,
}: Readonly<VerifyEmailStepProps>) {
  const { t } = useTranslations({
    en: { ...en, closed: API_ERROR_TRANSLATIONS_EN[SETUP_CLOSED] },
    de: { ...de, closed: API_ERROR_TRANSLATIONS_DE[SETUP_CLOSED] },
  });
  const navigate = useNavigate();
  const content = useRef<HTMLDivElement>(null);

  // The step opens by itself and takes the focused control away with the step before, or with the correction link.
  useEffect(() => {
    if (isActive && document.activeElement === document.body) content.current?.focus({ preventScroll: true });
  }, [isActive, isFinished]);

  return (
    <div ref={content} tabIndex={-1} className="flex flex-col gap-4 pt-1 outline-none">
      {/* Always there: screen readers announce a change in a live region, not one that comes with its text. */}
      <div role="status" className="flex flex-col gap-4">
        {isFinished ? (
          <StatusAlert status="success" title={t('finished.title')}>
            {t('finished.description')}
          </StatusAlert>
        ) : (
          <>
            {wasRefused && (
              <StatusAlert status="warning" title={t('closed.title')}>
                {t('closed.description')}
              </StatusAlert>
            )}
            <StatusAlert status="accent" title={t('unconfirmed.title')}>
              {t('unconfirmed.description')}
            </StatusAlert>
          </>
        )}
      </div>

      {isFinished && (
        <Button variant="primary" onPress={() => navigate('/', { replace: true })} data-cy="setup-go-to-sign-in">
          {t('actions.goToSignIn')}
        </Button>
      )}

      {!isFinished && onCorrectAdminDetails && (
        <Link
          className="text-sm cursor-pointer self-center"
          onPress={onCorrectAdminDetails}
          data-testid="wrong-admin-details-link"
        >
          <PencilIcon className="h-3.5 w-3.5 mr-1 inline" />
          {t('actions.wrongDetails')}
        </Link>
      )}
    </div>
  );
}
