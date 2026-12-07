import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import type { LicenseRefusal } from '../../utils/apiError';
import { LicenseRefusalToastDescription } from './LicenseRefusalToastDescription';
import { useLicenseRefusalMessage } from './useLicenseRefusalMessage';

/** The inline form of the license refusal toast, for errors that stay next to the action they block. */
export function LicenseRefusalAlert({ refusal }: Readonly<{ refusal: LicenseRefusal }>) {
  const { title } = useLicenseRefusalMessage(refusal);
  return (
    <Alert status="danger">
      <AlertContent>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>
          <LicenseRefusalToastDescription refusal={refusal} />
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}
