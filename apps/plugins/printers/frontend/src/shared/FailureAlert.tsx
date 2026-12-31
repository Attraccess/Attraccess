// Why something was refused, with the page that explains it when the server names one.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from './errorText';
import { HelpLink } from './HelpLink';

export function FailureAlert({ failure, 'data-cy': dataCy }: { failure: unknown; 'data-cy'?: string }) {
  const { language } = usePrinterTranslations();
  return (
    <StatusAlert role="alert" status="danger" title={errorText(failure, language)} data-cy={dataCy}>
      {failure instanceof PrintersApiError && <HelpLink url={failure.help} />}
    </StatusAlert>
  );
}
