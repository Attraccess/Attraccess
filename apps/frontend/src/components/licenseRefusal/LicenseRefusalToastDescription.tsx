import { Link } from '@heroui/react';
import type { LicenseRefusal } from '../../utils/apiError';
import { useLicenseRefusalMessage } from './useLicenseRefusalMessage';

/** The cause of a license refusal and what to do next, with a link to the license settings for those who may open them. */
export function LicenseRefusalToastDescription({ refusal }: Readonly<{ refusal: LicenseRefusal }>) {
  const { description, settingsLink } = useLicenseRefusalMessage(refusal);
  return (
    <span className="flex flex-col gap-1" data-cy="license-refusal-message">
      <span>{description}</span>
      {settingsLink && (
        <Link href={settingsLink.href} data-cy="license-refusal-settings-link">
          {settingsLink.label}
        </Link>
      )}
    </span>
  );
}
