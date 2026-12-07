import type { ReactNode } from 'react';
import { ModuleNotLicensed, PageHeader } from '@attraccess/plugins-frontend-ui';
import type { LicenseRefusal } from '../../utils/apiError';
import { useLicenseRefusalMessage } from './useLicenseRefusalMessage';

/** The page's own header, kept above the explanation; without its actions, which need the module. */
export interface ModuleNotLicensedHeader {
  /** The page's own title. A section inside a frame of its own leaves it out, and with it the header. */
  title?: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  /** Where the page's back button leads; below md it is the only way back on a phone. */
  backTo?: string;
}

interface Props extends ModuleNotLicensedHeader {
  refusal: LicenseRefusal;
  'data-cy'?: string;
}

/**
 * What a page shows instead of its content when the license refuses its module: the cause, and either a link to the
 * license settings (for users who may change them) or the advice to ask an administrator.
 */
export function ModuleNotLicensedPage({ refusal, title, subtitle, icon, backTo, 'data-cy': dataCy }: Readonly<Props>) {
  const message = useLicenseRefusalMessage(refusal, 'page');
  return (
    <>
      {title !== undefined && <PageHeader title={title} subtitle={subtitle} icon={icon} backTo={backTo} />}
      <ModuleNotLicensed
        title={message.title}
        description={message.description}
        settingsLink={message.settingsLink}
        data-cy={dataCy}
      />
    </>
  );
}
