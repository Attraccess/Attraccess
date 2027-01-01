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
  UseUserResourceAccessGetKeyFn,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../../components/toastProvider';
import type { PeopleTarget } from '../../../../resources/PeopleManagement/types';
import type { IntroductionTargetRef } from './accessModel';
import en from './en.json';
import de from './de.json';

/** Grants and revokes introductions of one user, with toasts. All reject when a request fails. */
export function useUserIntroductionMutations(userId: number) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const grantResource = useResourceIntroductionsGrant();
  const grantGroup = useResourceGroupIntroductionsGrant();
  const revokeResource = useResourceIntroductionsRevoke();
  const revokeGroup = useResourceGroupIntroductionsRevoke();

  const refresh = () => {
    const queryKeys = [
      UseUserResourceAccessGetKeyFn({ path: { userId } }),
      [useResourceIntroductionsGetManyKey],
      [useResourceIntroductionsGetPeopleKey],
      [useResourceIntroductionsGetHistoryKey],
      [useResourceGroupIntroductionsGetManyKey],
      [useResourceGroupIntroductionsGetHistoryKey],
    ];
    for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey });
  };

  const sendGrant = async ({ type, id }: PeopleTarget, comment: string): Promise<void> => {
    const body = { comment: comment || undefined };
    if (type === 'group') await grantGroup.mutateAsync({ path: { groupId: id, userId }, body });
    else await grantResource.mutateAsync({ path: { resourceId: id, userId }, body });
  };

  const grant = async (target: PeopleTarget, comment: string): Promise<void> => {
    try {
      await sendGrant(target, comment);
    } catch (error) {
      toast.error({ title: t('toasts.grantFailed'), description: (error as Error).message });
      throw error;
    }
    toast.success({ title: t('toasts.granted') });
    refresh();
  };

  /**
   * Grants one after the other and stops at the first failure. `onGranted` runs for each that worked, so the caller
   * knows what is left. The page is refreshed and the toast shown once, however many there are.
   */
  const grantAll = async (
    targets: IntroductionTargetRef[],
    comment: string,
    onGranted: (target: IntroductionTargetRef) => void,
  ): Promise<void> => {
    let count = 0;
    try {
      for (const target of targets) {
        try {
          await sendGrant(target, comment);
        } catch (error) {
          const description = t('toasts.grantFailedFor', { name: target.name, error: (error as Error).message });
          toast.error({ title: t('toasts.grantFailed'), description });
          throw error;
        }
        count += 1;
        onGranted(target);
      }
    } finally {
      if (count > 0) {
        toast.success({ title: count === 1 ? t('toasts.granted') : t('toasts.grantedMany', { count }) });
        refresh();
      }
    }
  };

  const revoke = async ({ type, id }: PeopleTarget, comment: string): Promise<void> => {
    const body = { comment: comment || undefined };
    try {
      if (type === 'group') await revokeGroup.mutateAsync({ path: { groupId: id, userId }, body });
      else await revokeResource.mutateAsync({ path: { resourceId: id, userId }, body });
    } catch (error) {
      toast.error({ title: t('toasts.revokeFailed'), description: (error as Error).message });
      throw error;
    }
    toast.success({ title: t('toasts.revoked') });
    refresh();
  };

  return { grant, grantAll, revoke };
}
