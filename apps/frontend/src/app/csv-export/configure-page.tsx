// Dedicated configuration page for one CSV export type
// FEATURE: CSV export — /csv-export/<type> shows template, columns, preview and download as normal page content
import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { AccessDenied } from '../unauthorized/accessDenied';
import { ModuleLicenseGate } from '../../components/licenseRefusal/ModuleLicenseGate';
import { isSwitchedOff } from '../../components/licenseRefusal/isSwitchedOff';
import { SwitchedOffModule } from '../../components/licenseRefusal/SwitchedOffModule';
import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';
import { BillingTransactionsExport } from './billing-transactions';
import { SelectedRangePill } from './date-range-section/selected-range-pill';
import { boundsToRange, boundsToSearch, parseRangeSearchParams, ExportTypeKey } from './range-search-params';
import { ResourceHoursSummaryExport } from './resource-hours-summary';
import { ResourceUsageExport } from './resource-usage';
import de from './de.json';
import en from './en.json';

interface Props {
  exportKey: ExportTypeKey;
  /** The license module the export's data needs; without it the page explains why instead of mounting the export. */
  module?: string;
}

export function CsvExportConfigurePage({ exportKey, module }: Props) {
  const { t } = useTranslations({ de, en });
  const [searchParams] = useSearchParams();

  const startParam = searchParams.get('start');
  const endParam = searchParams.get('end');
  // Keyed on the raw params so the Date objects (and the data queries built from them) stay stable across renders.
  const bounds = useMemo(
    () => parseRangeSearchParams(new URLSearchParams({ start: startParam ?? '', end: endParam ?? '' })),
    [startParam, endParam],
  );
  const range = useMemo(() => boundsToRange(bounds), [bounds]);

  const Export = {
    resourceUsageHours: ResourceUsageExport,
    resourceHoursSummary: ResourceHoursSummaryExport,
    billingTransactions: BillingTransactionsExport,
  }[exportKey];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 md:px-6 lg:px-8" data-cy="csv-export-page">
      <PageHeader
        title={t(`exports.${exportKey}.title`)}
        subtitle={
          <SelectedRangePill
            range={range}
            emptyLabel={t('range.empty')}
            summaryLabel={({ start, end, days }) => t('range.summary', { start, end, count: days })}
            dataCy="csv-export-page-range-pill"
          />
        }
        backTo={`/csv-export?${boundsToSearch(bounds)}`}
        noMargin
      />

      {module ? (
        <ModuleLicenseGate module={module}>
          <Export start={bounds.start} end={bounds.end} />
        </ModuleLicenseGate>
      ) : (
        <Export start={bounds.start} end={bounds.end} />
      )}
    </div>
  );
}

export function ResourceUsageExportPage() {
  return <CsvExportConfigurePage exportKey="resourceUsageHours" />;
}

// The route only checks resources.reports.export (route arrays are any-of): billing.read and the billing license
// module are checked here, before the page mounts the export and its data query. Without the module the page explains
// why instead.
export function BillingTransactionsExportPage() {
  const { hasPermission } = useAuth();
  const { status, refusal } = useModuleLicense('billing');

  if (!hasPermission('resources.reports.export') || !hasPermission('billing.read')) {
    return <AccessDenied />;
  }

  // Not even the heading before the license is known: it would flash before the "Not found" page.
  if (status === 'loading') return null;

  const page = <CsvExportConfigurePage exportKey="billingTransactions" module="billing" />;
  return isSwitchedOff(refusal) ? <SwitchedOffModule>{page}</SwitchedOffModule> : page;
}

export function ResourceHoursSummaryExportPage() {
  return <CsvExportConfigurePage exportKey="resourceHoursSummary" />;
}
