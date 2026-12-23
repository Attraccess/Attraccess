import { useCallback, useEffect, useId, useState } from 'react';
import {
  Alert,
  Button,
  Description,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  Radio,
  RadioGroup,
  Spinner,
} from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  DeleteOneSsoProviderData,
  SsoProvider,
  useDeleteOneSsoProvider,
  useGetSsoProviderRoleImpact,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import en from './en.json';
import de from './de.json';

type RoleHandling = NonNullable<NonNullable<DeleteOneSsoProviderData['query']>['roleHandling']>;

const HANDLINGS: RoleHandling[] = ['convert', 'delete'];

interface Props {
  provider: SsoProvider;
  onClose: () => void;
}

/** Asks what happens to the roles the provider gave, then deletes it. Mounted while it is open. */
export function DeleteSSOProviderModal({ provider, onClose }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const { success, warning, error: showError, licenseRefusal } = useToastMessage();
  const [handling, setHandling] = useState<RoleHandling | null>(null);
  const [rolesAppeared, setRolesAppeared] = useState(false);
  const refusalId = useId();

  // never a cached number: it decides what the user is asked
  const impact = useGetSsoProviderRoleImpact({ path: { id: provider.id } }, undefined, {
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const data = impact.isFetching || impact.isError ? undefined : impact.data;
  const mustChoose = (data?.affectedUserCount ?? 0) > 0;

  const deleteProvider = useDeleteOneSsoProvider();

  // deleted by someone else: there is nothing left to ask, and the list behind the dialog is out of date
  const closeAsGone = useCallback(async () => {
    warning({ title: t('deleteModal.alreadyDeleted') });
    onClose();
    await queryClient.invalidateQueries();
  }, [onClose, queryClient, t, warning]);
  const isGone = (impact.error as ApiError | null)?.status === 404;
  useEffect(() => {
    if (isGone) void closeAsGone();
  }, [isGone]); // eslint-disable-line react-hooks/exhaustive-deps -- once, not on every new callback identity

  const handleDelete = async () => {
    if (!data) return;
    // assignments of deleted accounts only: nobody's access changes, so they are kept without asking
    const unaskedHandling = data.hasRoleAssignments ? 'convert' : undefined;
    try {
      await deleteProvider.mutateAsync({
        path: { id: provider.id },
        query: { roleHandling: mustChoose ? (handling ?? undefined) : unaskedHandling },
      });
    } catch (error) {
      if ((error as ApiError).status === 404) {
        await closeAsGone();
      } else if ((error as ApiError).status === 409) {
        setHandling(null);
        setRolesAppeared(true);
        await impact.refetch();
      } else if (!licenseRefusal(error)) {
        showError({
          title: t('errorGeneric'),
          description: error instanceof Error ? error.message : t('failedToDelete'),
        });
      }
      return;
    }
    success({ title: t('providerDeleted'), description: t('providerDeletedDesc') });
    onClose();
    // providers, users, their roles and the role counts all change with this
    await queryClient.invalidateQueries();
  };

  return (
    <StandardModal isOpen onOpenChange={(open) => !open && onClose()} size="md">
      {({ close }) => (
        <>
          <ModalHeader>
            <ModalHeading>{t('deleteConfirmTitle', { name: provider.name })}</ModalHeading>
          </ModalHeader>
          <ModalBody>
            <div className="flex flex-col gap-4">
              <p>{t('deleteConfirmation', { name: provider.name })}</p>

              {impact.isFetching ? (
                <div className="flex items-center gap-2" data-cy="sso-provider-delete-loading">
                  <Spinner size="sm" />
                  <span>{t('deleteModal.loading')}</span>
                </div>
              ) : null}

              {impact.isError && !impact.isFetching ? (
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{t('deleteModal.loadFailed')}</Alert.Description>
                    <Button size="sm" variant="secondary" onPress={() => impact.refetch()} className="mt-2">
                      {t('deleteModal.retry')}
                    </Button>
                  </Alert.Content>
                </Alert>
              ) : null}

              {data && mustChoose ? (
                <>
                  {rolesAppeared ? (
                    <Alert status="warning">
                      <Alert.Indicator />
                      <Alert.Content>
                        <Alert.Description>{t('deleteModal.choiceRequired')}</Alert.Description>
                      </Alert.Content>
                    </Alert>
                  ) : null}
                  <p data-cy="sso-provider-delete-affected">
                    {t('deleteModal.affected', { count: data.affectedUserCount })}
                  </p>
                  <RadioGroup value={handling} onChange={(value) => setHandling(value as RoleHandling)}>
                    <Label className="sr-only">{t('deleteModal.choiceLabel')}</Label>
                    {HANDLINGS.map((option) => {
                      const refused = option === 'delete' && !!data.deleteRolesRefusal;
                      return (
                        <Radio
                          key={option}
                          value={option}
                          isDisabled={refused}
                          aria-describedby={refused ? refusalId : undefined}
                          data-cy={`sso-provider-delete-roles-${option}`}
                        >
                          <Radio.Content>
                            <Radio.Control>
                              <Radio.Indicator />
                            </Radio.Control>
                            <Label>{t(`deleteModal.${option}.label`)}</Label>
                          </Radio.Content>
                          <Description>{t(`deleteModal.${option}.description`)}</Description>
                        </Radio>
                      );
                    })}
                  </RadioGroup>
                  {/* not inside the disabled option, which would dim the reason until it cannot be read */}
                  {data.deleteRolesRefusal ? (
                    <Alert status="warning">
                      <Alert.Indicator />
                      <Alert.Content>
                        <Alert.Description id={refusalId}>
                          {t(`deleteModal.refusal.${data.deleteRolesRefusal}`)}
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  ) : null}
                </>
              ) : null}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onPress={close}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              onPress={handleDelete}
              isPending={deleteProvider.isPending}
              isDisabled={!data || (mustChoose && !handling)}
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
