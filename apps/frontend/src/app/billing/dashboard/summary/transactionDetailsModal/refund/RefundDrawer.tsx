import { Button, StandardDrawer, useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import {
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  FieldError,
  Form,
  Input,
  TextField,
} from '@heroui/react';
import en from './en.json';
import de from './de.json';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  UseGetBillingBalanceKeyFn,
  useGetBillingConfiguration,
  useGetBillingTransaction,
  UseGetBillingTransactionKeyFn,
  useGetBillingTransactionsKey,
  useRefundTransaction,
  UseRefundTransactionKeyFn,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../../components/toastProvider';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../../../../hooks/useAuth';
import { formatCredits } from '@attraccess/shared';
import { parseAmount } from '../../../../parseAmount';
import API_ERROR_TRANSLATIONS_DE from '../../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../../global-translations/api-errors.en.json';

interface Props {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** The owner of the transaction: a billing manager refunds transactions of other users. */
  userId: number;
  transactionId: number;
}

export function RefundDrawer(props: Readonly<Props>) {
  const { isOpen, onOpenChange, userId, transactionId } = props;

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
  const { language } = useTranslationState();
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { hasPermission } = useAuth();
  const canRefund = hasPermission('billing.manage');

  const { data: transaction, refetch } = useGetBillingTransaction({ path: { userId, transactionId } }, undefined, {
    enabled: canRefund,
  });
  const { data: configuration } = useGetBillingConfiguration();
  const minorUnit = configuration?.minorUnit ?? 2;
  const refundable = transaction?.refundableAmount ?? 0;

  // The text of the amount field: the language's decimal separator, no grouping, which parseAmount refuses.
  const refundableText = formatCredits(refundable, minorUnit, {
    locale: language,
    useGrouping: false,
    minimumFractionDigits: minorUnit,
  });

  const [amountText, setAmountText] = useState('');
  const amount = parseAmount(amountText, minorUnit);
  const exceedsRefundable = amount !== null && amount > refundable;
  const canSubmit = amount !== null && amount >= 1 && !exceedsRefundable;

  // Whether the amount was typed since the drawer opened: a reload of the transaction must not replace it then.
  const isEdited = useRef(false);
  // isRefunding is only current after a re-render: a double click or double Enter gets in before that.
  const isSubmitted = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Counted per transaction, not per drawer: one opened again for it must not send a second refund meanwhile.
  const mutationKey = [transactionId];
  const isRefunding = useIsMutating({ mutationKey: UseRefundTransactionKeyFn(mutationKey) }) > 0;

  // Every opening starts over, so an edit that was cancelled is not kept, and reloads what is left to refund.
  useEffect(() => {
    if (!isOpen) return;
    isEdited.current = false;
    isSubmitted.current = false;
    refetch();
  }, [isOpen, refetch]);

  // Suggests what is left. A typed amount stays, unless what is left dropped below it.
  useEffect(() => {
    if (!isOpen) return;
    setAmountText((current) =>
      !isEdited.current || (parseAmount(current, minorUnit) ?? 0) > refundable ? refundableText : current,
    );
  }, [isOpen, refundable, refundableText, minorUnit]);

  // With nothing left the button disables. Focus on it would fall to the page, out of reach of the drawer's Escape.
  useEffect(() => {
    if (isOpen && refundable === 0) inputRef.current?.focus();
  }, [isOpen, refundable]);

  const reload = () => {
    queryClient.invalidateQueries({ queryKey: [useGetBillingTransactionsKey] });
    queryClient.invalidateQueries({ queryKey: UseGetBillingTransactionKeyFn({ path: { userId, transactionId } }) });
    queryClient.invalidateQueries({ queryKey: UseGetBillingBalanceKeyFn({ path: { userId } }) });
  };

  const { mutate: refundTransaction } = useRefundTransaction(mutationKey, {
    onSuccess: () => {
      reload();
      toast.success({ title: t('success.toast.title'), description: t('success.toast.description') });
    },
    onError: (error) => {
      isSubmitted.current = false;
      reload();
      toast.apiError({
        error: error as Error,
        t,
        tExists,
        baseTranslationKey: 'api',
      });
    },
  });

  const onSubmit = useCallback(() => {
    // Enter in the amount field submits too, and it is not blocked by the disabled or pending button: never refund
    // twice, and never an amount the button would not.
    if (!canSubmit || isRefunding || isSubmitted.current) return;
    isSubmitted.current = true;
    refundTransaction(
      { path: { transactionId }, body: { amount } },
      {
        // Not called once this drawer is gone, for another row's one. Opened again meanwhile, it may hold a new amount.
        onSuccess: () => {
          if (isSubmitted.current) onOpenChange(false);
        },
      },
    );
  }, [canSubmit, refundTransaction, amount, transactionId, isRefunding, onOpenChange]);

  if (!canRefund || !configuration || !transaction) {
    return null;
  }

  return (
    <StandardDrawer isOpen={isOpen} onOpenChange={onOpenChange}>
      <DrawerHeader>
        <DrawerHeading className="text-lg font-semibold">{t('title')}</DrawerHeading>
      </DrawerHeader>

      <DrawerBody>
        <Form
          onSubmit={(event) => {
            // Enter submits the form: without this the browser reloads the page and loses the selected user.
            event.preventDefault();
            onSubmit();
          }}
          className="flex flex-col gap-4"
        >
          <TextField
            aria-label={t('inputs.amount')}
            value={amountText}
            onChange={(value) => {
              isEdited.current = true;
              setAmountText(value);
            }}
            isInvalid={amountText !== '' && (amount === null || exceedsRefundable)}
          >
            <Input ref={inputRef} inputMode="decimal" />
            <FieldError>
              {exceedsRefundable
                ? t('inputs.exceedsRefundable', {
                    amount: refundableText,
                    currency: configuration.currency,
                  })
                : t('inputs.invalidAmount')}
            </FieldError>
          </TextField>
          <input type="submit" hidden />
        </Form>
      </DrawerBody>

      <DrawerFooter>
        <Button variant="primary" onPress={onSubmit} isPending={isRefunding} isDisabled={!canSubmit}>
          {t('actions.refund')}
        </Button>
      </DrawerFooter>
    </StandardDrawer>
  );
}
