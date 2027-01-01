// The page of the printer's maker that explains a fault or a refusal, in the person's language where there is one.
import type { Localized } from '../api';
import { usePrinterTranslations } from '../i18n';
import { localized } from './format';

export function HelpLink({ url }: { url: Localized | undefined }) {
  const { t, language } = usePrinterTranslations();
  if (!url) return null;
  return (
    <a className="pr:underline" href={localized(url, language)} target="_blank" rel="noreferrer noopener">
      {t('card.faultHelp')}
    </a>
  );
}
