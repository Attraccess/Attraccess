import {
  useResourceGroupIntroductionsGetHistoryKey,
  useResourceGroupIntroductionsGetManyKey,
  useResourceGroupIntroductionsGrant,
  useResourceGroupIntroductionsRevoke,
  useResourceIntroductionsGetHistoryKey,
  useResourceIntroductionsGetManyKey,
  useResourceIntroductionsGetPeopleKey,
  useResourceIntroductionsGrant,
  useResourceIntroductionsRevoke,
  UseUserIntroductionsGetManyKeyFn,
  UseUserResourceAccessGetKeyFn,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../../components/toastProvider';
import type { PeopleTarget } from '../../../../resources/PeopleManagement/types';
import en from './en.json';
import de from './de.json';

/** Grants and revokes introductions of one user, with toasts. Both reject when the request fails. */
export function useUserIntroductionMutations(userId: number) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const options = (done: 'granted' | 'revoked', failed: 'grantFailed' | 'revokeFailed') => ({
    onSuccess: () => {
      toast.success({ title: t(`toasts.${done}`) });
      const queryKeys = [
        UseUserIntroductionsGetManyKeyFn({ path: { userId } }),
        UseUserResourceAccessGetKeyFn({ path: { userId } }),
        [useResourceIntroductionsGetManyKey],
        [useResourceIntroductionsGetPeopleKey],
        [useResourceIntroductionsGetHistoryKey],
        [useResourceGroupIntroductionsGetManyKey],
        [useResourceGroupIntroductionsGetHistoryKey],
      ];
      for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error: Error) => toast.error({ title: t(`toasts.${failed}`), description: error.message }),
  });

  const grantResource = useResourceIntroductionsGrant(undefined, options('granted', 'grantFailed'));
  const grantGroup = useResourceGroupIntroductionsGrant(undefined, options('granted', 'grantFailed'));
  const revokeResource = useResourceIntroductionsRevoke(undefined, options('revoked', 'revokeFailed'));
  const revokeGroup = useResourceGroupIntroductionsRevoke(undefined, options('revoked', 'revokeFailed'));

  const grant = async ({ type, id }: PeopleTarget, comment: string): Promise<void> => {
    const body = { comment: comment || undefined };
    if (type === 'group') await grantGroup.mutateAsync({ path: { groupId: id, userId }, body });
    else await grantResource.mutateAsync({ path: { resourceId: id, userId }, body });
  };

  const revoke = async ({ type, id }: PeopleTarget, comment: string): Promise<void> => {
    const body = { comment: comment || undefined };
    if (type === 'group') await revokeGroup.mutateAsync({ path: { groupId: id, userId }, body });
    else await revokeResource.mutateAsync({ path: { resourceId: id, userId }, body });
  };

  return { grant, revoke };
}
