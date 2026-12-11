import { AlertTriangleIcon, InfoIcon } from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIndicator,
  AlertTitle,
  Description,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  Radio,
  RadioGroup,
  TextArea,
} from '@heroui/react';
import {
  type IssueRecoveryResultDto,
  type RecoveryOverviewDto,
  TwoFactorRecoveryMethod,
  useListTwoFactorIdentityCheckReaders,
  useRecoverUserTwoFactor,
} from '@attraccess/react-query-client';
import { Button, StandardModal, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import { IdentityCardCheck } from './IdentityCardCheck';
import { recoveryErrorNotice } from './recoveryErrorNotice';
import { useInvalidateRecoveryOverview } from './useInvalidateRecoveryOverview';
import en from './en.json';
import de from './de.json';

const MIN_REASON = 10;
const MAX_REASON = 500;

interface RecoverTwoFactorModalProps {
  userId: number;
  overview: RecoveryOverviewDto;
  onClose: () => void;
  /** The server answered: a one-time code to reveal, or a request that waits for a second administrator. */
  onResult: (result: IssueRecoveryResultDto) => void;
}

/** Starts the recovery of a user's two-factor sign-in: how the identity was checked, why, and the confirmation. */
export function RecoverTwoFactorModal({ userId, overview, onClose, onResult }: Readonly<RecoverTwoFactorModalProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const formatDateTime = useDateTimeFormatter();
  const invalidate = useInvalidateRecoveryOverview();
  const [method, setMethod] = useState<TwoFactorRecoveryMethod>(TwoFactorRecoveryMethod.IN_PERSON);
  const [reason, setReason] = useState('');
  const [identityCheckId, setIdentityCheckId] = useState<string | null>(null);

  const inPersonOnly = !!overview.inPersonOnlyUntil;
  const { data: options } = useListTwoFactorIdentityCheckReaders({ path: { userId } }, undefined, { retry: false });
  // Card tap stays visible when it cannot be used, with the reason, so an administrator knows why it is not offered.
  const cardUnavailableReason = inPersonOnly ? 'inPersonOnly' : options && !options.eligible ? 'noAesCard' : null;
  const cardAvailable = !cardUnavailableReason && !!options?.eligible;

  const {
    mutate: recover,
    isPending,
    error,
  } = useRecoverUserTwoFactor(undefined, {
    onSuccess: (result) => {
      void invalidate();
      onResult(result);
    },
  });

  const trimmedReason = reason.trim();
  const noApprover = overview.privileged && overview.eligibleApproverCount === 0;
  const canSubmit =
    trimmedReason.length >= MIN_REASON &&
    trimmedReason.length <= MAX_REASON &&
    (method === TwoFactorRecoveryMethod.IN_PERSON || identityCheckId !== null) &&
    !noApprover &&
    !overview.blockedUntil;
  const notice = error ? recoveryErrorNotice(error, t, tExists, formatDateTime) : null;

  return (
    <StandardModal
      isOpen
      backdropProps={{ isDismissable: false }}
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
      size="md"
      data-cy="two-factor-recovery-modal"
    >
      <ModalHeader>
        <ModalHeading>{t('modal.title')}</ModalHeading>
      </ModalHeader>
      <ModalBody className="flex flex-col gap-4">
        <Alert status="warning" data-cy="two-factor-recovery-warning">
          {/* status only colours the indicator and title, so the indicator is what makes this read as a warning. */}
          <AlertIndicator>
            <AlertTriangleIcon size={16} />
          </AlertIndicator>
          <AlertContent>
            <AlertDescription>{t('modal.warning')}</AlertDescription>
          </AlertContent>
        </Alert>
        {overview.privileged && (
          <Alert status={noApprover ? 'danger' : 'accent'} data-cy="two-factor-recovery-privileged-note">
            <AlertIndicator>{noApprover ? <AlertTriangleIcon size={16} /> : <InfoIcon size={16} />}</AlertIndicator>
            <AlertContent>
              <AlertDescription>{t(noApprover ? 'modal.noApprover' : 'modal.privileged')}</AlertDescription>
            </AlertContent>
          </Alert>
        )}

        <RadioGroup
          value={method}
          onChange={(value) => {
            setMethod(value as TwoFactorRecoveryMethod);
            setIdentityCheckId(null);
          }}
          data-cy="two-factor-recovery-method"
        >
          <Label>{t('modal.methodLabel')}</Label>
          {[TwoFactorRecoveryMethod.IN_PERSON, TwoFactorRecoveryMethod.CARD_TAP].map((option) => (
            <Radio
              key={option}
              value={option}
              isDisabled={option === TwoFactorRecoveryMethod.CARD_TAP && !cardAvailable}
              data-cy={`two-factor-recovery-method-${option}`}
            >
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(`modal.method.${option}.label`)}</Label>
              </Radio.Content>
              <Description>
                {option === TwoFactorRecoveryMethod.CARD_TAP && cardUnavailableReason
                  ? t(`modal.method.card_tap.${cardUnavailableReason}`)
                  : t(`modal.method.${option}.description`)}
              </Description>
            </Radio>
          ))}
        </RadioGroup>

        {method === TwoFactorRecoveryMethod.CARD_TAP && (
          <IdentityCardCheck userId={userId} readers={options?.readers ?? []} onPassedChange={setIdentityCheckId} />
        )}

        <div className="flex flex-col gap-1">
          <Label htmlFor="two-factor-recovery-reason">{t('modal.reasonLabel')}</Label>
          <TextArea
            id="two-factor-recovery-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={MAX_REASON}
            rows={3}
            data-cy="two-factor-recovery-reason-input"
          />
          <Description>{t('modal.reasonHelp')}</Description>
        </div>

        {notice && (
          <Alert status="danger" data-cy="two-factor-recovery-error">
            <AlertIndicator>
              <AlertTriangleIcon size={16} />
            </AlertIndicator>
            <AlertContent>
              <AlertTitle>{notice.title}</AlertTitle>
              <AlertDescription>{notice.description}</AlertDescription>
            </AlertContent>
          </Alert>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" onPress={onClose} isDisabled={isPending} data-cy="two-factor-recovery-cancel-button">
          {t('actions.cancel')}
        </Button>
        <Button
          variant="primary"
          isPending={isPending}
          isDisabled={!canSubmit || isPending}
          onPress={() =>
            recover({
              path: { userId },
              body: {
                method,
                reason: trimmedReason,
                ...(method === TwoFactorRecoveryMethod.CARD_TAP && identityCheckId ? { identityCheckId } : {}),
              },
            })
          }
          data-cy="two-factor-recovery-submit-button"
        >
          {t(overview.privileged ? 'modal.submitRequest' : 'modal.submitIssue')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
