import {
  Alert,
  AlertContent,
  AlertTitle,
  cn,
  Form,
  NumberField,
  NumberFieldDecrementButton,
  NumberFieldGroup,
  NumberFieldIncrementButton,
  NumberFieldInput,
  Spinner,
} from '@heroui/react';
import { SumUpIcon } from '../../../../components/icons/sumup.icon';
import { Select } from '../../../../components/select/index';
import { ShownAmountReporter } from './ShownAmountReporter';
import { TransactionProcessingCard } from './transactionProcessingStatus/index';
import { Button, PageHeader, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import {
  BillingTransaction,
  useGetBillingBalance,
  useGetBillingConfiguration,
  useGetBillingTransactionsKey,
  useGetSumUpConfiguration,
  useGetSumUpReaders,
  useTopUpWithSumUpReader,
} from '@attraccess/react-query-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../../hooks/useAuth';
import { dbCurrencyToUserCurrency, userCurrencyToDbCurrency } from '@attraccess/shared';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';

export interface Props {
  className?: string;
  title?: string;
  subtitle?: string;
  desiredAmount?: number;
  onProcessingComplete?: () => void;
}

export function BillingDashboardTopupCard(props: Props) {
  const { className, title, subtitle, desiredAmount, onProcessingComplete } = props;
  const { t, tExists } = useTranslations({
    en: {
      ...en,
      api: API_ERROR_TRANSLATIONS_EN,
    },
    de: {
      ...de,
      api: API_ERROR_TRANSLATIONS_DE,
    },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const [topUpTransaction, setTopUpTransaction] = useState<BillingTransaction | null>(null);

  // isPending is only current after a re-render: a double click or double Enter would start two checkouts.
  const isSubmitted = useRef(false);
  const finishedTransactionId = useRef<number | undefined>(undefined);

  const { data: configuration } = useGetBillingConfiguration();
  const {
    data: sumUpConfiguration,
    isLoading: isLoadingSumUpConfiguration,
    isError: isSumUpConfigurationError,
  } = useGetSumUpConfiguration();
  const { data: readers } = useGetSumUpReaders();
  const { mutate: topUpWithSumUpReader, isPending: isPendingTopUpWithSumUpReader } = useTopUpWithSumUpReader(
    undefined,
    {
      onSuccess: (topupTransaction) => {
        setTopUpTransaction(topupTransaction);
        queryClient.invalidateQueries({ queryKey: [useGetBillingTransactionsKey] });
      },
      onError: (error: Error) => {
        isSubmitted.current = false;
        toast.apiError({
          error,
          t,
          tExists,
          baseTranslationKey: 'api',
        });
      },
    },
  );

  const DEFAULT_DESIRED_AMOUNT = 10;
  const MIN_AMOUNT = 1;
  const [amount, setAmount] = useState<number>(desiredAmount ?? DEFAULT_DESIRED_AMOUNT);
  // `amount` changes only when the field is left. Until then what it shows decides whether the button is enabled: a
  // click on a disabled one would only leave the field, and be lost.
  const [shownAmount, setShownAmount] = useState<number>(amount);
  const [readerId, setReaderId] = useState<string>('');

  useEffect(() => {
    setReaderId(readers?.[0]?.id ?? '');
  }, [readers]);

  const { user: currentUser } = useAuth();
  const { data: balance } = useGetBillingBalance({ path: { userId: currentUser?.id ?? 0 } });

  useEffect(() => {
    if (!configuration) {
      return;
    }

    let actualDesiredAmount = desiredAmount ?? DEFAULT_DESIRED_AMOUNT;
    if (desiredAmount !== undefined) {
      if ((balance?.value ?? 0) < 0) {
        actualDesiredAmount += dbCurrencyToUserCurrency(Math.abs(balance?.value ?? 0), configuration.minorUnit);
      }
    }

    // The field never shows less than the minimum.
    setAmount(Math.max(MIN_AMOUNT, Math.ceil(actualDesiredAmount)));
  }, [balance, desiredAmount, configuration]);

  // An emptied field is NaN; less than one minor unit cannot be charged.
  const hasAmount = userCurrencyToDbCurrency(amount, configuration?.minorUnit ?? 2) >= 1;
  // Leaving the field raises less to the minimum, which nobody has seen yet at that moment.
  const isShownAmountPayable = shownAmount >= MIN_AMOUNT;

  const onSubmit = useCallback(() => {
    if (!readerId) {
      return;
    }

    if (!configuration) {
      return;
    }

    if (!hasAmount || isPendingTopUpWithSumUpReader || isSubmitted.current) {
      return;
    }
    isSubmitted.current = true;

    topUpWithSumUpReader({
      body: {
        amount: userCurrencyToDbCurrency(amount, configuration.minorUnit),
        readerId,
      },
    });
  }, [amount, hasAmount, isPendingTopUpWithSumUpReader, topUpWithSumUpReader, readerId, configuration]);

  const formatNumber = useNumberFormatter();

  if (isLoadingSumUpConfiguration) {
    return (
      <div className={cn('w-full flex flex-col gap-6', className)}>
        <PageHeader title={title ?? t('title')} subtitle={subtitle ?? t('subtitle')} icon={<SumUpIcon />} noMargin />
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      </div>
    );
  }

  if (isSumUpConfigurationError || !sumUpConfiguration?.enabled) {
    return (
      <div className={cn('w-full flex flex-col gap-6', className)}>
        <PageHeader title={title ?? t('title')} subtitle={subtitle ?? t('subtitle')} icon={<SumUpIcon />} noMargin />
        <Alert status={isSumUpConfigurationError ? 'danger' : 'warning'}>
          <AlertContent>
            <AlertTitle>{t('unavailable.title')}</AlertTitle>
            <p className="text-sm">{t('unavailable.description')}</p>
          </AlertContent>
        </Alert>
      </div>
    );
  }

  if (topUpTransaction) {
    return (
      <TransactionProcessingCard
        transactionId={topUpTransaction.id}
        onProcessingComplete={() => {
          // The card can report one checkout several times, even once the next one has started.
          if (finishedTransactionId.current === topUpTransaction.id) return;
          finishedTransactionId.current = topUpTransaction.id;
          isSubmitted.current = false;
          setTopUpTransaction(null);
          onProcessingComplete?.();
        }}
      />
    );
  }

  return (
    <div className={cn('w-full flex flex-col gap-6', className)}>
      <PageHeader title={title ?? t('title')} subtitle={subtitle ?? t('subtitle')} icon={<SumUpIcon />} noMargin />

      <Form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {(readers ?? []).length > 1 && (
          <Select
            items={readers?.map((reader) => ({ key: reader.id, label: reader.name })) ?? []}
            label={t('inputs.reader.label')}
            value={readerId}
            onChange={(key) => setReaderId(key as string)}
          />
        )}

        <NumberField
          aria-label={t('inputs.amount.label')}
          value={amount}
          onChange={(value) => setAmount(value)}
          minValue={MIN_AMOUNT}
          // The shown amount is the charged one: nothing below a minor unit.
          formatOptions={{ maximumFractionDigits: configuration?.minorUnit ?? 2 }}
        >
          {({ state }) => (
            <NumberFieldGroup>
              <ShownAmountReporter amount={state.numberValue} onChange={setShownAmount} />
              <NumberFieldDecrementButton>-</NumberFieldDecrementButton>
              <NumberFieldInput
                onKeyDown={(event) => {
                  // Enter would submit the form with the minimum instead of what is shown.
                  if (event.key === 'Enter' && !isShownAmountPayable) event.preventDefault();
                }}
              />
              <NumberFieldIncrementButton>+</NumberFieldIncrementButton>
            </NumberFieldGroup>
          )}
        </NumberField>
        <input type="submit" hidden />
      </Form>

      <Alert status="warning">
        <AlertContent>
          <AlertTitle>{t('topUpInstructions.title')}</AlertTitle>
          <p className="max-w-[600px] text-sm whitespace-pre-wrap text-wrap">{t('topUpInstructions.description')}</p>
        </AlertContent>
      </Alert>

      <div className="flex justify-end">
        <Button
          variant="primary"
          onPress={onSubmit}
          isPending={isPendingTopUpWithSumUpReader}
          isDisabled={!readerId || !isShownAmountPayable}
        >
          {hasAmount && isShownAmountPayable
            ? t('actions.topUp', { amount: formatNumber(amount), currency: configuration?.currency })
            : t('actions.topUpWithoutAmount')}
        </Button>
      </div>
    </div>
  );
}
