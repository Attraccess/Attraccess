// CSV export landing page — date range picker and export type cards
// FEATURE: CSV export — top level page for /csv-export route; each card opens its dedicated configuration page
import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { DateValue, RangeValue } from '@heroui/react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DateRangeSection } from './date-range-section';
import { computeRange, Preset, rangeToDateBounds } from './date-range-section/compute-range';
import { ExportTypeSection } from './export-type-section';
import {
  boundsToRange,
  boundsToSearch,
  EXPORT_PATHS,
  ExportTypeKey,
  parseRangeSearchParams,
} from './range-search-params';
import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';
import de from './de.json';
import en from './en.json';

const DEFAULT_PRESET: Preset = 'last30d';

export function CsvExport() {
  const { t } = useTranslations({ de, en });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const hasBilling = useModuleLicense('billing').status === 'licensed';

  // Coming back from a configuration page keeps the range that was in its URL.
  const initial = useMemo(() => parseRangeSearchParams(searchParams), [searchParams]);
  const [preset, setPreset] = useState<Preset>(initial.isFallback ? DEFAULT_PRESET : 'custom');
  const [dateRange, setDateRange] = useState<RangeValue<DateValue> | null>(
    initial.isFallback ? computeRange(DEFAULT_PRESET) : boundsToRange(initial),
  );

  // Picking a preset sets its range; only a hand-picked calendar range switches the chip to "custom".
  const handlePresetChange = useCallback((next: Preset) => {
    setPreset(next);
    if (next !== 'custom') setDateRange(computeRange(next));
  }, []);

  const handleRangeChange = useCallback((next: RangeValue<DateValue>) => {
    setDateRange(next);
    setPreset('custom');
  }, []);

  const now = useRef(new Date());

  const openExport = useCallback(
    (key: ExportTypeKey) => {
      const bounds = rangeToDateBounds(dateRange, now.current);
      navigate(`${EXPORT_PATHS[key]}?${boundsToSearch(bounds)}`);
    },
    [dateRange, navigate],
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 md:px-6 lg:px-8 py-6 flex flex-col gap-6">
      <PageHeader
        title={t('title')}
        subtitle={t(hasBilling ? 'subtitle' : 'subtitleWithoutBilling')}
        backTo="/statistics"
        noMargin
      />

      <DateRangeSection
        preset={preset}
        range={dateRange}
        onPresetChange={handlePresetChange}
        onRangeChange={handleRangeChange}
        t={t}
      />

      <ExportTypeSection range={dateRange} onOpen={openExport} t={t} />
    </div>
  );
}
