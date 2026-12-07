import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import type { LicenseRefusal } from '../../utils/apiError';
import { LicenseRefusalToastDescription } from './LicenseRefusalToastDescription';
import { LicenseRefusalToastTitle } from './LicenseRefusalToastTitle';

/** The inline form of the license refusal toast, for errors that stay next to the action they block. */
export function LicenseRefusalAlert({ refusal }: Readonly<{ refusal: LicenseRefusal }>) {
  return (
    // Announced like the toast it replaces, since it appears after an action and can sit below the fold.
    <Alert status="danger" role="alert">
      <AlertContent>
        <AlertTitle>
          <LicenseRefusalToastTitle refusal={refusal} />
        </AlertTitle>
        <AlertDescription>
          <LicenseRefusalToastDescription refusal={refusal} />
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}
