import { useState } from 'react';
import { ApiError, useRegenerateTwoFactorRecoveryCodes } from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { OneTimeCodeInput } from '../../../components/OneTimeCodeInput';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import { RecoveryCodesDialog } from './RecoveryCodesDialog';
import en from './en.json';
import de from './de.json';

interface RecoveryCodesSectionProps {
  /** How many unused recovery codes the user has left. */
  remaining: number;
  /** Called after new codes were generated and the user confirmed that they saved them. */
  onChanged: () => void;
}

/** Account → two-factor: recovery codes left, a hint when they run out, and generating new ones with an authenticator code. */
export function RecoveryCodesSection({ remaining, onChanged }: Readonly<RecoveryCodesSectionProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const [code, setCode] = useState('');
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const { mutate: regenerate, isPending } = useRegenerateTwoFactorRecoveryCodes(undefined, {
    onSuccess: (result) => {
      setCode('');
      setNewCodes(result.recoveryCodes);
    },
    onError: (error) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
  });

  return (
    <div className="flex flex-col gap-3" data-cy="two-factor-recovery-codes">
      <div>
        <div className="text-sm font-medium">{t('codes.title')}</div>
        <div className="text-sm text-default-500" data-cy="two-factor-recovery-codes-remaining">
          {remaining > 0 ? t('codes.remaining', { count: remaining }) : t('codes.remainingNone')}
        </div>
      </div>
      {remaining === 0 && <p className="text-sm text-warning">{t('codes.noneHint')}</p>}
      {remaining > 0 && remaining <= 3 && <p className="text-sm text-default-500">{t('codes.lowHint')}</p>}
      <p className="text-sm text-default-500">{t('codes.generateIntro')}</p>
      <OneTimeCodeInput
        label={t('codes.codeLabel')}
        value={code}
        onChange={setCode}
        isDisabled={isPending}
        data-cy="two-factor-regenerate-code-input"
      />
      <div>
        <Button
          variant="secondary"
          isPending={isPending}
          isDisabled={isPending || !/^\d{6}$/.test(code.replace(/\s/g, ''))}
          onPress={() => regenerate({ body: { code: code.trim() } })}
          data-cy="two-factor-regenerate-button"
        >
          {t('codes.generateButton')}
        </Button>
      </div>
      <p className="text-xs text-default-400">{t('codes.passkeyHint')}</p>
      {newCodes && (
        <RecoveryCodesDialog
          codes={newCodes}
          onConfirmed={() => {
            setNewCodes(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
