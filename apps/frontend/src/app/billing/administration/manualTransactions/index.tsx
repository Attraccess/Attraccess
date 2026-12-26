import { FieldError, Input, TextField } from '@heroui/react';
import { HandCoinsIcon } from 'lucide-react';
import { Button, PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ComponentPropsWithoutRef, useCallback, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';
import {
  useCreateManualTransaction,
  UseGetBillingBalanceKeyFn,
  useGetBillingConfiguration,
  useGetBillingTransactionsKey,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import { parseAmount } from '../../parseAmount';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';

interface Props {
  userId?: number;
}

export function ManualTransactionsCard(props: Props & Omit<ComponentPropsWithoutRef<'section'>, 'children'>) {
  const { userId, className, ...sectionProps } = props;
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

  const [amountText, setAmountText] = useState('0');

  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const { data: configuration } = useGetBillingConfiguration();
  const amount = configuration ? parseAmount(amountText, configuration.minorUnit) : null;

  // isPending is only current after a re-render: a double click or double Enter gets in before that. A successful
  // booking keeps the flag until a new amount is typed, so a second press cannot book the old one again.
  const isSubmitted = useRef(false);
  // Whether the field was typed in while the booking ran: that text is the next amount, so success must not reset it.
  const isTypedSinceSubmit = useRef(false);

  /** The list and the balance of the user a booking was made for, who may no longer be the selected one. */
  const reload = (bookedUserId: number) => {
    queryClient.invalidateQueries({ queryKey: [useGetBillingTransactionsKey] });
    queryClient.invalidateQueries({ queryKey: UseGetBillingBalanceKeyFn({ path: { userId: bookedUserId } }) });
  };

  const { mutate: createManualTransaction, isPending: isCreatingManualTransaction } = useCreateManualTransaction(
    undefined,
    {
      onSuccess: (_transaction, variables) => {
        if (isTypedSinceSubmit.current) {
          isSubmitted.current = false;
        } else {
          setAmountText('0');
        }
        toast.success({
          title: t('toast.success.title'),
          description: t('toast.success.description'),
        });

        reload(variables.path.userId);
      },
      onError: (error: Error, variables) => {
        isSubmitted.current = false;
        reload(variables.path.userId);
        toast.apiError({
          error,
          t,
          tExists,
          baseTranslationKey: 'api',
        });
      },
    },
  );

  const handleCreateTransaction = useCallback(() => {
    if (!userId || !amount || isCreatingManualTransaction || isSubmitted.current) {
      return;
    }
    isSubmitted.current = true;
    isTypedSinceSubmit.current = false;
    createManualTransaction({ path: { userId }, body: { amount } });
  }, [userId, amount, createManualTransaction, isCreatingManualTransaction]);

  return (
    <section {...sectionProps} className={twMerge('w-full flex flex-col gap-4', className)}>
      <PageHeader title={t('title')} subtitle={t('subtitle')} icon={<HandCoinsIcon />} noMargin />

      <TextField
        aria-label={t('inputs.amount')}
        value={amountText}
        onChange={(value) => {
          setAmountText(value);
          isTypedSinceSubmit.current = true;
          if (!isCreatingManualTransaction) isSubmitted.current = false;
        }}
        isInvalid={!!configuration && !['', '-'].includes(amountText.trim()) && amount === null}
      >
        {/* Selected on focus: typed behind the "0", "-5" would read "0-5". No inputMode: iPhone number pads lack a minus. */}
        <Input onFocus={(event) => event.currentTarget.select()} />
        <FieldError>{t('inputs.invalidAmount')}</FieldError>
      </TextField>

      <div className="flex justify-end">
        <Button
          variant="primary"
          onPress={handleCreateTransaction}
          isPending={isCreatingManualTransaction}
          isDisabled={!amount}
        >
          {t('actions.createTransaction')}
        </Button>
      </div>
    </section>
  );
}
