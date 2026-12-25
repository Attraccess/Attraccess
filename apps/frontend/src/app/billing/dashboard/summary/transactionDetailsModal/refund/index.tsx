import { Button, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  Form,
  NumberField,
  NumberFieldDecrementButton,
  NumberFieldGroup,
  NumberFieldIncrementButton,
  NumberFieldInput,
  useOverlayState,
} from '@heroui/react';
import en from './en.json';
import de from './de.json';
import { useCallback, useRef, useState } from 'react';
import {
  UseGetBillingBalanceKeyFn,
  useGetBillingConfiguration,
  useGetBillingTransaction,
  UseGetBillingTransactionKeyFn,
  useGetBillingTransactionsKey,
  useRefundTransaction,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import { dbCurrencyToUserCurrency, userCurrencyToDbCurrency } from '@attraccess/shared';
import { useAuth } from '../../../../../../hooks/useAuth';
import API_ERROR_TRANSLATIONS_DE from '../../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../../global-translations/api-errors.en.json';

interface Props {
  children: (onOpen: () => void) => React.ReactNode;
  /** The owner of the transaction: a billing manager refunds transactions of other users. */
  userId: number;
  transactionId: number;
}

export function RefundModal(props: Props) {
  const { children, userId, transactionId } = props;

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

  const { open, isOpen, setOpen, close } = useOverlayState();
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { hasPermission } = useAuth();
  const canRefund = hasPermission('billing.manage');

  // Only billing managers see the refund action, so nobody else loads the transaction for it.
  const { data: transaction } = useGetBillingTransaction({ path: { userId, transactionId } }, undefined, {
    enabled: canRefund,
  });

  const [amount, setAmount] = useState(0);

  // isRefunding is only current after a re-render: a double click or double Enter gets in before that.
  const isSubmitted = useRef(false);

  // Every opening starts from the full transaction amount, so an edit that was cancelled is not kept.
  const openWithFullAmount = useCallback(() => {
    isSubmitted.current = false;
    if (transaction) {
      setAmount(Math.abs(transaction.amount));
    }
    open();
  }, [open, transaction]);

  const { mutate: refundTransaction, isPending: isRefunding } = useRefundTransaction(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [useGetBillingTransactionsKey] });
      queryClient.invalidateQueries({ queryKey: UseGetBillingTransactionKeyFn({ path: { userId, transactionId } }) });
      queryClient.invalidateQueries({ queryKey: UseGetBillingBalanceKeyFn({ path: { userId } }) });
      close();
    },
    onError: (error) => {
      isSubmitted.current = false;
      toast.apiError({
        error: error as Error,
        t,
        tExists,
        baseTranslationKey: 'api',
      });
    },
  });

  const onSubmit = useCallback(() => {
    // Enter in the amount field submits too, and it is not blocked by the pending button: never refund twice.
    if (isRefunding || isSubmitted.current) return;
    isSubmitted.current = true;
    refundTransaction({ path: { transactionId }, body: { amount } });
  }, [refundTransaction, amount, transactionId, isRefunding]);

  const { data: configuration } = useGetBillingConfiguration();

  if (!canRefund) {
    return null;
  }

  if (!configuration || !transaction) {
    return null;
  }

  return (
    <>
      {children && children(openWithFullAmount)}
      <StandardDrawer isOpen={isOpen} onOpenChange={setOpen}>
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
            <NumberField
              aria-label={t('inputs.amount')}
              value={dbCurrencyToUserCurrency(amount, configuration.minorUnit)}
              onChange={(value) => setAmount(userCurrencyToDbCurrency(value, configuration.minorUnit))}
              minValue={dbCurrencyToUserCurrency(1, configuration.minorUnit)}
              maxValue={dbCurrencyToUserCurrency(Math.abs(transaction.amount), configuration.minorUnit)}
            >
              <NumberFieldGroup>
                <NumberFieldDecrementButton>-</NumberFieldDecrementButton>
                <NumberFieldInput />
                <NumberFieldIncrementButton>+</NumberFieldIncrementButton>
              </NumberFieldGroup>
            </NumberField>
            <input type="submit" hidden />
          </Form>
        </DrawerBody>

        <DrawerFooter>
          <Button variant="primary" onPress={onSubmit} isPending={isRefunding}>
            {t('actions.refund')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
    </>
  );
}
