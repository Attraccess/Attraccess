import type { DeviceValueDto } from '@attraccess/react-query-client';
import { DeviceReadingText } from '../shared/DeviceReadingText';
import { deviceValueName } from '../shared/deviceValueName';
import { useListTranslations } from './useListTranslations';

const MOST_SHOWN = 3;

/** The first values of a device; its own page has all of them. */
export function DeviceValuesCell({ values }: Readonly<{ values: readonly DeviceValueDto[] }>) {
  const { t, language } = useListTranslations();
  if (values.length === 0) return '—';
  return (
    <ul className="min-w-48 max-w-72 text-sm">
      {values.slice(0, MOST_SHOWN).map((value) => (
        <li key={`${value.part}/${value.state}`} className="wrap-anywhere">
          <span className="text-muted">{deviceValueName(value, language)}:</span>{' '}
          <DeviceReadingText kind={value} reading={value.reading} />
        </li>
      ))}
      {values.length > MOST_SHOWN && <li className="text-muted">{t('more', { count: values.length - MOST_SHOWN })}</li>}
    </ul>
  );
}
