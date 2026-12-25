import { useEffect, useId, useRef, useState } from 'react';
import { Alert, Button, ModalBody, ModalFooter, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  DeleteOneSsoProviderData,
  SsoProvider,
  SsoProviderDeletionResultDto,
  useDeleteOneSsoProvider,
  useGetSsoProviderRoleImpact,
  useGetSsoProviderRoleImpactKey,
} from '@attraccess/react-query-client';
import { ChoiceRadioGroup } from '../../../components/ChoiceRadioGroup';
import { useToastMessage } from '../../../components/toastProvider';
import { useSingleFlight } from '../../../hooks/useSingleFlight';
import { DeleteSSOProviderUsers, type UserHandling } from './DeleteSSOProviderUsers';
import { keptReasonLines } from './keptReasonLines';
import en from './en.json';
import de from './de.json';

type RoleHandling = NonNullable<NonNullable<DeleteOneSsoProviderData['query']>['roleHandling']>;

const HANDLINGS: RoleHandling[] = ['convert', 'delete'];

interface Props {
  provider: SsoProvider;
  onClose: () => void;
}

/** Asks what happens to the provider's users and the roles it gave, then deletes it. Mounted while it is open. */
export function DeleteSSOProviderModal({ provider, onClose }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const { success, warning, error: showError, licenseRefusal } = useToastMessage();
  const [handling, setHandling] = useState<RoleHandling | null>(null);
  const [userHandling, setUserHandling] = useState<UserHandling | null>(null);
  const [changed, setChanged] = useState<'roles' | 'users' | null>(null);
  const refusalId = useId();
  const content = useRef<HTMLDivElement>(null);

  // never a cached number: it decides what the user is asked
  const impact = useGetSsoProviderRoleImpact({ path: { id: provider.id } }, undefined, {
    gcTime: 0,
    staleTime: 0,
    retry: false,
    // a reload replaces the choice with the loading state, so returning to the tab must not start one
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const loadFailed = impact.isError && !impact.isFetching;
  const data = impact.isFetching || impact.isError ? undefined : impact.data;
  const hasUsers = (data?.linkedUserCount ?? 0) > 0;
  const selfLockout = !!data?.ownAccountLinked && !data.emailConfigured;
  // a reload may refuse what was chosen before it
  const userChoice = userHandling === 'delete' && !data?.mayDeleteUsers ? null : userHandling;
  const deletesUsers = hasUsers && userChoice === 'delete';
  // deleted users need no question about their roles
  const roles = deletesUsers ? data?.afterUserDeletion : data;
  const mustChoose = (!hasUsers || !!userChoice) && !selfLockout && (roles?.affectedUserCount ?? 0) > 0;
  const choice = handling === 'delete' && roles?.deleteRolesRefusal ? null : handling;

  const deleteProvider = useDeleteOneSsoProvider();
  const once = useSingleFlight();

  // providers, users, their roles and the role counts all change with a deletion; only the question about the provider
  // that is gone must not be asked again
  const closeAndRefresh = async () => {
    onClose();
    await queryClient.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] !== useGetSsoProviderRoleImpactKey,
    });
  };

  // deleted by someone else: there is nothing left to ask, and the list behind the dialog is out of date
  const closeAsGone = async () => {
    warning({ title: t('deleteModal.alreadyDeleted') });
    await closeAndRefresh();
  };
  const isGone = (impact.error as ApiError | null)?.status === 404;
  useEffect(() => {
    if (isGone) void closeAsGone();
  }, [isGone]); // eslint-disable-line react-hooks/exhaustive-deps -- once, not on every render

  // the numbers of the dialog may be outdated: say what really happened, and why
  const describeResult = ({ deletedUsers, keptUsers, keptReasons, emailSent }: SsoProviderDeletionResultDto) => {
    if (deletedUsers + keptUsers === 0) return t('providerDeletedDesc');
    const reasons = keptReasonLines(keptReasons, t);
    return [
      deletedUsers > 0 ? t('deletedToast.deleted', { count: deletedUsers }) : null,
      keptUsers > 0 && reasons.length === 0 ? t('deletedToast.kept', { count: keptUsers }) : null,
      ...reasons,
      keptUsers > 0 ? t(emailSent ? 'deletedToast.emailSent' : 'deletedToast.noEmail') : null,
    ]
      .filter(Boolean)
      .join(' ');
  };

  const handleDelete = async () => {
    if (!data) return;
    // assignments of deleted accounts only: nobody's access changes, so they are kept without asking
    const unaskedHandling = data.hasRoleAssignments && !deletesUsers ? 'convert' : undefined;
    let result: Awaited<ReturnType<typeof deleteProvider.mutateAsync>>;
    try {
      result = await deleteProvider.mutateAsync({
        path: { id: provider.id },
        query: {
          roleHandling: mustChoose ? (choice ?? undefined) : unaskedHandling,
          userHandling: hasUsers ? (userChoice ?? undefined) : undefined,
        },
      });
    } catch (error) {
      const { status, body } = error as ApiError;
      if (status === 404) return closeAsGone();
      // the reload disables the button that was just pressed: keep the focus, and with it Esc, inside the dialog
      if (status === 409 || status === 403) content.current?.focus();
      if (status === 409) {
        const code = (body as { message?: string } | undefined)?.message;
        const usersChanged = code === 'SSO_USER_HANDLING_REQUIRED' || code === 'SSO_SELF_LOCKOUT';
        setHandling(null);
        // roles that appeared meanwhile are a new question; what happens to the users is already answered
        if (usersChanged) setUserHandling(null);
        setChanged(usersChanged ? 'users' : 'roles');
        await impact.refetch();
        return;
      }
      if (licenseRefusal(error)) return;
      if (status === 403 && (choice === 'delete' || deletesUsers)) {
        // the roles or the user's own permissions changed meanwhile: the reloaded dialog says why it is refused
        const reloaded = await impact.refetch();
        if (reloaded.isSuccess) {
          const refused = deletesUsers ? reloaded.data.afterUserDeletion : reloaded.data;
          if (refused?.deleteRolesRefusal || (deletesUsers && !reloaded.data.mayDeleteUsers)) return;
        }
      }
      showError({
        title: t('errorGeneric'),
        description: error instanceof Error ? error.message : t('failedToDelete'),
      });
      return;
    }
    success({ title: t('providerDeleted'), description: describeResult(result) });
    await closeAndRefresh();
  };

  return (
    // stays open while deleting, so that its result is not lost
    <StandardModal isOpen onOpenChange={(open) => !open && !deleteProvider.isPending && onClose()} size="md">
      {({ close }) => (
        <>
          <ModalHeader>
            <ModalHeading>{t('deleteConfirmTitle', { name: provider.name })}</ModalHeading>
          </ModalHeader>
          <ModalBody>
            <div ref={content} tabIndex={-1} className="flex flex-col gap-4 outline-none">
              <p>{t('deleteConfirmation', { name: provider.name })}</p>

              {!data && !loadFailed ? (
                <div role="status" className="flex items-center gap-2" data-cy="sso-provider-delete-loading">
                  <Spinner size="sm" />
                  <span>{t('deleteModal.loading')}</span>
                </div>
              ) : null}

              {loadFailed ? (
                <Alert status="danger" role="alert">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{t('deleteModal.loadFailed')}</Alert.Description>
                    <Button size="sm" variant="secondary" onPress={() => impact.refetch()} className="mt-2">
                      {t('deleteModal.retry')}
                    </Button>
                  </Alert.Content>
                </Alert>
              ) : null}

              {changed && data && !selfLockout ? (
                <Alert status="warning" role="alert">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>
                      {t(changed === 'users' ? 'deleteModal.users.changed' : 'deleteModal.choiceRequired')}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}

              {data && hasUsers ? (
                <DeleteSSOProviderUsers
                  impact={data}
                  value={userChoice}
                  onChange={setUserHandling}
                  takenBack={userHandling === 'delete' && !data.mayDeleteUsers}
                />
              ) : null}

              {data && mustChoose ? (
                <>
                  <p data-cy="sso-provider-delete-affected">
                    {t('deleteModal.affected', { count: roles?.affectedUserCount ?? 0 })}
                  </p>
                  {/* Not inside the disabled option, which would dim the reason until it cannot be read. Announced when it
                      takes back a choice; otherwise it is read together with that option. */}
                  {roles?.deleteRolesRefusal ? (
                    <Alert status="warning" role={handling === 'delete' ? 'alert' : undefined}>
                      <Alert.Indicator />
                      <Alert.Content>
                        <Alert.Description id={refusalId}>
                          {t(`deleteModal.refusal.${roles.deleteRolesRefusal}`)}
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  ) : null}
                  <ChoiceRadioGroup<RoleHandling>
                    label={t('deleteModal.choiceLabel')}
                    isLabelHidden
                    value={choice}
                    onChange={setHandling}
                    dataCyPrefix="sso-provider-delete-roles"
                    options={HANDLINGS.map((option) => ({
                      value: option,
                      label: t(`deleteModal.${option}.label`),
                      description: t(`deleteModal.${option}.description`),
                      refusedBy: option === 'delete' && roles?.deleteRolesRefusal ? refusalId : undefined,
                    }))}
                  />
                </>
              ) : null}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onPress={close} isDisabled={deleteProvider.isPending}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              onPress={() => once(handleDelete)}
              isPending={deleteProvider.isPending}
              isDisabled={!data || selfLockout || (hasUsers && !userChoice) || (mustChoose && !choice)}
              data-cy="sso-provider-delete-confirm-button"
            >
              {t('deleteText')}
            </Button>
          </ModalFooter>
        </>
      )}
    </StandardModal>
  );
}
