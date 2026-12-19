import { Button, cn, Skeleton } from '@heroui/react';
import { Edit2Icon } from 'lucide-react';
import { Fragment, HTMLAttributes, useState } from 'react';
import { useGetBillingBalance } from '@attraccess/react-query-client';
import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { useAuth } from '../../../../hooks/useAuth';
import { useCreditsFormatter } from '../../../../hooks/useCreditsFormatter';
import { ResourceBillingInfoEditor } from './editor';
import { LiveSessionBilling } from './metering/LiveSessionBilling';
import { EnergySettlementNotices, MeterSetupNotice } from './metering/MeterNotices';
import { BillingDetails } from './BillingDetails';
import { exampleCost } from './exampleCost';
import { useResourceBilling } from './useResourceBilling';
import de from './de.json';
import en from './en.json';

export interface ResourceBillingInfoProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  resourceId: number;
  /** `user`: balance, prices, live session and cost estimate. `prices`: the price rows with their editor. */
  view?: 'user' | 'prices';
}

export function ResourceBillingInfo(props: Readonly<ResourceBillingInfoProps>) {
  const { resourceId, view = 'user', className, ...htmlProps } = props;
  const isUserView = view === 'user';

  const { t } = useTranslations({ en, de });
  const billing = useResourceBilling(resourceId);
  const { perUse, perMinute, perOperatingMinute, meters, isFree, hasMeterSessions } = billing;
  const formatNumber = useNumberFormatter();
  const formatCredits = useCreditsFormatter(billing.minorUnit);

  const { user: currentUser, hasPermission } = useAuth();
  // This hook runs before the early return below, so it needs its own license check: without the billing license
  // the balance is not polled.
  const hasBilling = useModuleLicense('billing').status === 'licensed';
  const { data: balance } = useGetBillingBalance({ path: { userId: currentUser?.id ?? 0 } }, undefined, {
    refetchInterval: 5000,
    enabled: isUserView && hasBilling,
  });
  const adjustedBalance = billing.currency ? dbCurrencyToUserCurrency(balance?.value ?? 0, billing.minorUnit) : 0;

  const [exampleSessionMinutes, setExampleSessionMinutes] = useState(10);
  const [exampleOperatingMinutes, setExampleOperatingMinutes] = useState(10);

  const billingFactor = currentUser?.billingFactor ?? 100;
  const cost = exampleCost(billing, exampleSessionMinutes, exampleOperatingMinutes, billingFactor);
  // An example past the billing range (an extreme duration) is shown as a dash.
  const exampleResultingBalance = cost === null ? null : adjustedBalance - cost;

  if (!billing.applies) return null;
  if (!billing.currency) return <Skeleton className="h-10 w-full" />;
  // Managers see the zero prices of a free resource, so they can change them.
  if (isUserView && isFree && !hasMeterSessions && !hasPermission('billing.manage')) return null;
  const currency = billing.currency;

  const dlClass = 'grid grid-cols-2 gap-x-4 gap-y-2 text-sm items-center [&>dt]:wrap-anywhere';
  const valueClass = 'text-right min-w-0 wrap-anywhere';

  const billingContent = (
    <div className="flex flex-col gap-3">
      {isUserView && (
        <dl className={dlClass} aria-label={t('table.ariaLabel')}>
          <dt>{t('balance.label')}</dt>
          <dd className={cn(valueClass, 'font-medium', adjustedBalance < 0 ? 'text-danger' : 'text-success')}>
            {t('billingValue', {
              credits: formatNumber(adjustedBalance),
              currency: currency,
            })}
          </dd>
        </dl>
      )}

      <dl className={cn(dlClass, isUserView && 'border-t border-divider pt-3')}>
        <dt>{t('perUse.label')}</dt>
        <dd className={cn(valueClass, 'text-warning')}>
          {t('billingValue', { credits: formatNumber(perUse), currency: currency })}
        </dd>
        <dt>{t('perMinute.label')}</dt>
        <dd className={cn(valueClass, 'text-warning')}>
          {t('billingValue', {
            credits: formatNumber(perMinute),
            currency: currency,
          })}
        </dd>
        <dt>{t('perOperatingMinute.label')}</dt>
        <dd className={cn(valueClass, 'text-warning')}>
          {t('billingValue', {
            credits: formatNumber(perOperatingMinute),
            currency: currency,
          })}
        </dd>
        {meters
          .filter((meter) => meter.creditsPerUnit > 0)
          .map((meter) => (
            <Fragment key={meter.id}>
              <dt>
                {meter.name}
                <br />
                <small>{t('perUnit')}</small>
              </dt>
              <dd className={cn(valueClass, 'text-warning')}>
                {t('billingValue', {
                  credits: formatCredits(meter.creditsPerUnit),
                  currency: currency,
                })}
              </dd>
            </Fragment>
          ))}
        {billing.additionalItems.map((item) => (
          <Fragment key={JSON.stringify(item)}>
            <dt>{item.name}</dt>
            <dd className={cn(valueClass, 'text-warning')}>
              {t('billingValue', {
                credits: formatNumber(dbCurrencyToUserCurrency(item.unitPrice * item.quantity, billing.minorUnit)),
                currency: currency,
              })}
              <br />
              <small>{t('perUnit')}</small>
            </dd>
          </Fragment>
        ))}
      </dl>

      {!isUserView && <MeterSetupNotice resourceId={resourceId} />}
      {!isUserView && <EnergySettlementNotices resourceId={resourceId} />}

      {isUserView && (
        <div className="border-t border-divider pt-3 empty:hidden">
          <LiveSessionBilling
            resourceId={resourceId}
            currency={currency}
            minorUnit={billing.minorUnit}
            dlClass={dlClass}
            valueClass={valueClass}
          />
        </div>
      )}

      {isUserView && (
        <dl className={cn(dlClass, 'border-t border-divider pt-3')}>
          <BillingDetails
            sessionMinutes={exampleSessionMinutes}
            operatingMinutes={exampleOperatingMinutes}
            onSessionMinutesChange={(value) => {
              setExampleSessionMinutes(value);
              setExampleOperatingMinutes((operatingMinutes) => Math.min(operatingMinutes, value));
            }}
            onOperatingMinutesChange={setExampleOperatingMinutes}
          />
          <dd className={valueClass}>
            {cost === null ? '–' : t('billingValue', { credits: formatNumber(cost), currency })}
            {cost !== null && billingFactor !== 100 && (
              <>
                <br />
                <small>{t('example.billingFactorNote', { factor: formatNumber(billingFactor) })}</small>
              </>
            )}
          </dd>
          <dt className="font-medium">{t('exampleResultingBalance.label')}</dt>
          <dd
            className={cn(
              valueClass,
              'font-semibold text-base',
              exampleResultingBalance !== null && (exampleResultingBalance < 0 ? 'text-danger' : 'text-success'),
            )}
          >
            {exampleResultingBalance === null
              ? '–'
              : t('billingValue', { credits: formatNumber(exampleResultingBalance), currency })}
          </dd>
        </dl>
      )}
    </div>
  );

  return (
    <div className={className} data-cy={`resource-billing-${view}`} {...htmlProps}>
      {!isUserView && (
        <ResourceBillingInfoEditor resourceId={resourceId}>
          {(onOpen) => (
            <Button variant="secondary" size="sm" className="mb-3" onPress={onOpen}>
              <Edit2Icon size={14} />
              {t('actions.edit')}
            </Button>
          )}
        </ResourceBillingInfoEditor>
      )}
      {billingContent}
    </div>
  );
}
