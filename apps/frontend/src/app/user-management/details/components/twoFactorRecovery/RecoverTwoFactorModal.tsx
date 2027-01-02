import { AlertTriangleIcon, InfoIcon } from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIndicator,
  AlertTitle,
  Description,
  FieldError,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  Radio,
  RadioGroup,
  TextArea,
  TextField,
} from '@heroui/react';
import {
  type ApiError,
  type IssueRecoveryResultDto,
  type RecoveryOverviewDto,
  TwoFactorRecoveryMethod,
  TwoFactorRecoveryRequestStatus,
  useListTwoFactorIdentityCheckReaders,
  useRecoverUserTwoFactor,
} from '@attraccess/react-query-client';
import { Button, StandardModal, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import { getApiErrorCode, getApiErrorMessage } from '../../../../../utils/apiError';
import { IdentityCardCheck } from './IdentityCardCheck';
import { normalizeRecoveryText } from './normalizeRecoveryText';
import { recoveryErrorNotice } from './recoveryErrorNotice';
import { useInvalidateRecoveryOverview } from './useInvalidateRecoveryOverview';
import en from './en.json';
import de from './de.json';

const METHODS = [TwoFactorRecoveryMethod.IN_PERSON, TwoFactorRecoveryMethod.CARD_TAP];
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
  const [reasonTouched, setReasonTouched] = useState(false);
  const [identityCheckId, setIdentityCheckId] = useState<string | null>(null);
  // Remounting the card check clears a check the server no longer accepts (used, or passed over 10 minutes ago).
  const [cardCheckKey, setCardCheckKey] = useState(0);

  const inPersonOnly = !!overview.inPersonOnlyUntil;
  const hasReaders = useModuleLicense('attractap').status === 'licensed';
  const { data: options } = useListTwoFactorIdentityCheckReaders({ path: { userId } }, undefined, {
    retry: false,
    enabled: hasReaders,
  });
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
    onError: (refusal) => {
      const apiError = refusal as ApiError;
      const missing = 'TwoFactorRecoveryIdentityCheckMissing';
      if (getApiErrorCode(apiError) === missing || getApiErrorMessage(apiError) === missing) {
        setIdentityCheckId(null);
        setCardCheckKey((key) => key + 1);
      }
    },
  });

  const cleanReason = normalizeRecoveryText(reason);
  const reasonValid = cleanReason.length >= MIN_REASON && cleanReason.length <= MAX_REASON;
  const noApprover = overview.privileged && overview.eligibleApproverCount === 0;
  // A new recovery replaces an open request or an unused code of an administrator.
  const replaces = overview.pendingRequest
    ? overview.pendingRequest.status === TwoFactorRecoveryRequestStatus.APPROVED
      ? t('modal.replaces.approvedRequest', { date: String(formatDateTime(overview.pendingRequest.approvalExpiresAt)) })
      : t('modal.replaces.pendingRequest', { date: String(formatDateTime(overview.pendingRequest.expiresAt)) })
    : overview.activeCode
      ? t('modal.replaces.activeCode', { date: String(formatDateTime(overview.activeCode.expiresAt)) })
      : null;
  const canSubmit =
    reasonValid &&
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
            <AlertDescription>{t(hasReaders ? 'modal.warning' : 'modal.warningWithoutReaders')}</AlertDescription>
          </AlertContent>
        </Alert>
        {replaces && (
          <Alert status="warning" data-cy="two-factor-recovery-replaces-note">
            <AlertIndicator>
              <AlertTriangleIcon size={16} />
            </AlertIndicator>
            <AlertContent>
              <AlertDescription>{replaces}</AlertDescription>
            </AlertContent>
          </Alert>
        )}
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
          {METHODS.filter((option) => hasReaders || option !== TwoFactorRecoveryMethod.CARD_TAP).map((option) => (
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
          <IdentityCardCheck
            key={cardCheckKey}
            userId={userId}
            readers={options?.readers ?? []}
            onPassedChange={setIdentityCheckId}
          />
        )}

        <TextField
          value={reason}
          onChange={setReason}
          onBlur={() => setReasonTouched(true)}
          isInvalid={reasonTouched && !reasonValid}
          isRequired
        >
          <Label>{t('modal.reasonLabel')}</Label>
          <TextArea maxLength={MAX_REASON} rows={3} data-cy="two-factor-recovery-reason-input" />
          <Description>{t('modal.reasonHelp')}</Description>
          <FieldError>{t('modal.reasonInvalid', { count: cleanReason.length })}</FieldError>
        </TextField>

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
                reason: cleanReason.text,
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
