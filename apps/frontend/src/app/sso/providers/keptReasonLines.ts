import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { SsoProviderDeletionResultDto } from '@attraccess/react-query-client';

type KeptReasons = SsoProviderDeletionResultDto['keptReasons'];

const KEPT_REASONS = ['self', 'missingPermissions', 'activeSession', 'lastAdministrator'] as const;

/** One sentence per reason for which users are kept although deleting them was chosen. */
export function keptReasonLines(kept: KeptReasons, t: TFunction): string[] {
  return KEPT_REASONS.filter((reason) => kept[reason] > 0).map((reason) =>
    t(`deleteModal.users.kept.${reason}`, { count: kept[reason] }),
  );
}
