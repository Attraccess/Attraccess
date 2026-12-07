import { ModuleNotLicensed, PageHeader } from '@attraccess/plugins-frontend-ui';
import type { LicenseRefusal } from '../../utils/apiError';
import { useLicenseRefusalMessage } from './useLicenseRefusalMessage';

interface Props {
  refusal: LicenseRefusal;
  /** The page's own title, shown above the explanation. A section inside a frame of its own leaves it out. */
  title?: string;
  'data-cy'?: string;
}

/**
 * What a page shows instead of its content when the license refuses its module: the cause, and either a link to the
 * license settings (for users who may change them) or the advice to ask an administrator.
 */
export function ModuleNotLicensedPage({ refusal, title, 'data-cy': dataCy }: Readonly<Props>) {
  const message = useLicenseRefusalMessage(refusal, 'page');
  return (
    <>
      {title !== undefined && <PageHeader title={title} />}
      <ModuleNotLicensed
        title={message.title}
        description={message.description}
        settingsLink={message.settingsLink}
        data-cy={dataCy}
      />
    </>
  );
}
