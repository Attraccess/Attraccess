// The printing profile, for people who choose it themselves instead of a quality.
import type { NozzleProfiles, SliceChoices } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { SearchSelect } from '../shared/SearchSelect';
import { processOptions } from './processOptions';

const FROM_QUALITY = 'from-quality';

export function ProcessChoice({
  profiles: { processes },
  process,
  isGone,
  onChange,
}: {
  profiles: NozzleProfiles;
  process: SliceChoices['process'];
  isGone: boolean;
  /** Null: the one of the quality. */
  onChange: (key: string | null) => void;
}) {
  const { t, language } = usePrinterTranslations();
  return (
    <SearchSelect
      label={t('slicer.choices.process')}
      value={isGone ? null : (process ?? FROM_QUALITY)}
      options={[
        { value: FROM_QUALITY, label: t('slicer.choices.fromQuality') },
        ...processOptions(processes, language, t),
      ]}
      onChange={(key) => onChange(key === FROM_QUALITY ? null : key)}
      placeholder={t('slicer.choices.choose')}
      dataCy="printers-slicer-process"
    />
  );
}
