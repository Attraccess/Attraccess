import { useId, useState } from 'react';
import { Alert, Button, ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmableButton, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  DisconnectUserSsoData,
  GetUserSsoLinkResponse,
  useDisconnectUserSso,
} from '@attraccess/react-query-client';
import { ChoiceRadioGroup } from '../../../../../components/ChoiceRadioGroup';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import { useSingleFlight } from '../../../../../hooks/useSingleFlight';
import en from '../../en.json';
import de from '../../de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';

type RoleHandling = NonNullable<NonNullable<DisconnectUserSsoData['query']>['roleHandling']>;

const HANDLINGS: RoleHandling[] = ['convert', 'delete'];

interface Props {
  userId: number;
  name: string;
  isSelf: boolean;
  /** A disabled account cannot sign in and is sent no email. */
  isDisabledAccount: boolean;
  link: GetUserSsoLinkResponse;
  /** The short text action of the side panel instead of the full button. */
  isCompact?: boolean;
}

/** Disconnects one user from SSO. Asks what happens to the roles from the provider when there are any. */
export function DisconnectSso({ userId, name, isSelf, isDisabledAccount, link, isCompact }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const { roleName } = useRbacCatalogTranslations();
  const queryClient = useQueryClient();
  const { success, warning, apiError } = useToastMessage();
  const [isOpen, setIsOpen] = useState(false);
  const [handling, setHandling] = useState<RoleHandling | null>(null);
  const refusalId = useId();
  const blockedId = useId();
  const disconnect = useDisconnectUserSso();
  const once = useSingleFlight();

  const hasRoles = link.roles.length > 0;
  const choice = handling === 'delete' && link.deleteRolesRefusal ? null : handling;
  const blocked = isSelf && !link.emailConfigured;
  const emailKey = isDisabledAccount ? 'disabled' : link.emailConfigured ? (isSelf ? 'emailSelf' : 'email') : 'noEmail';
  // SSO already stopped working when the provider was deleted, and a disabled account has no sessions
  const descriptionKey = isDisabledAccount
    ? 'descriptionDisabled'
    : `${link.providerDeleted ? 'descriptionProviderDeleted' : 'description'}${isSelf ? 'Self' : ''}`;
  const endsSessions = !link.providerDeleted && !isDisabledAccount;
  const message = [
    t(`sso.disconnect.${descriptionKey}`, { name }),
    endsSessions ? t(isSelf ? 'sso.disconnect.sessionsSelf' : 'sso.disconnect.sessions') : null,
    t(`sso.disconnect.${emailKey}`),
  ]
    .filter(Boolean)
    .join(' ');

  /** Whether it worked: after a failure the dialog stays open. */
  const handleDisconnect = async () => {
    let done = false;
    try {
      const result = await disconnect.mutateAsync({
        path: { id: userId },
        query: { roleHandling: hasRoles ? (choice ?? undefined) : undefined },
      });
      done = true;
      setIsOpen(false);
      (result.sessionsLeftOpen ? warning : success)({
        title: t('sso.disconnect.success.title'),
        description: [
          t(`sso.disconnect.success.${result.emailSent ? 'emailSent' : isDisabledAccount ? 'disabled' : 'noEmail'}`),
          result.administratorKept ? t('sso.disconnect.success.administratorKept') : null,
          result.sessionsLeftOpen
            ? t(`sso.disconnect.success.${isSelf ? 'sessionsLeftOpenSelf' : 'sessionsLeftOpen'}`)
            : null,
        ]
          .filter(Boolean)
          .join(' '),
      });
    } catch (error) {
      apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api', fallbackKey: 'generic' });
    }
    // also after a refusal: the link or its roles changed meanwhile
    void queryClient.invalidateQueries();
    return done;
  };
  const confirmDisconnect = async () => {
    if (!(await once(handleDisconnect))) throw new Error('The user was not disconnected');
  };

  const label = t(isCompact ? 'sso.disconnect.confirm' : 'sso.disconnect.button');
  // The short label says what is disconnected only by its place.
  const ariaLabel = isCompact ? `${label}: ${t('sso.title')}` : undefined;
  const variant = isCompact ? 'ghost' : 'danger-soft';

  return (
    <div className={isCompact ? 'flex shrink-0 flex-col items-end gap-1' : 'flex flex-col gap-2'}>
      <div className="flex justify-end">
        {hasRoles ? (
          <Button
            variant={variant}
            size={isCompact ? 'sm' : 'md'}
            className={isCompact ? 'text-accent' : undefined}
            aria-label={ariaLabel}
            aria-describedby={blocked ? blockedId : undefined}
            fullWidth={!isCompact}
            isDisabled={blocked}
            isPending={disconnect.isPending}
            onPress={() => {
              setHandling(null);
              setIsOpen(true);
            }}
            data-cy="user-sso-disconnect-button"
          >
            {label}
          </Button>
        ) : (
          <ConfirmableButton
            label={label}
            status="error"
            isDisabled={blocked}
            isPending={disconnect.isPending}
            buttonProps={{
              variant,
              size: isCompact ? 'sm' : 'md',
              fullWidth: !isCompact,
              className: isCompact ? 'text-accent' : undefined,
              'aria-label': ariaLabel,
              'aria-describedby': blocked ? blockedId : undefined,
            }}
            confirm={{
              title: t('sso.disconnect.title'),
              message,
              confirmLabel: t('sso.disconnect.confirm'),
              cancelLabel: t('sso.disconnect.cancel'),
              confirmDataCy: 'user-sso-disconnect-confirm-button',
            }}
            onConfirm={confirmDisconnect}
            data-cy="user-sso-disconnect-button"
          />
        )}
      </div>
      {blocked ? (
        <p id={blockedId} className={isCompact ? 'max-w-44 text-right text-xs text-muted' : 'text-xs text-muted'}>
          {t('sso.disconnect.selfNoEmail')}
        </p>
      ) : null}

      <StandardModal isOpen={isOpen} onOpenChange={(open) => !disconnect.isPending && setIsOpen(open)} size="md">
        {({ close }) => (
          <>
            <ModalHeader>
              <ModalHeading>{t('sso.disconnect.title')}</ModalHeading>
            </ModalHeader>
            <ModalBody>
              <div className="flex flex-col gap-4">
                <p>{message}</p>
                <p>{t('sso.disconnect.roles.intro', { roles: link.roles.map(roleName).join(', ') })}</p>
                {link.deleteRolesRefusal ? (
                  <Alert status="warning" role={handling === 'delete' ? 'alert' : undefined}>
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Description id={refusalId}>
                        {t(`sso.disconnect.refusal.${link.deleteRolesRefusal}`)}
                      </Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}
                <ChoiceRadioGroup<RoleHandling>
                  label={t('sso.disconnect.roles.label')}
                  isLabelHidden
                  value={choice}
                  onChange={setHandling}
                  dataCyPrefix="user-sso-disconnect-roles"
                  options={HANDLINGS.map((option) => ({
                    value: option,
                    label: t(`sso.disconnect.roles.${option}.label`),
                    description: t(`sso.disconnect.roles.${option}.description`),
                    refusedBy: option === 'delete' && link.deleteRolesRefusal ? refusalId : undefined,
                  }))}
                />
              </div>
            </ModalBody>
            <ModalFooter>
              <Button variant="ghost" onPress={close} isDisabled={disconnect.isPending}>
                {t('sso.disconnect.cancel')}
              </Button>
              <Button
                variant="danger"
                onPress={() => once(handleDisconnect)}
                isPending={disconnect.isPending}
                isDisabled={!choice}
                data-cy="user-sso-disconnect-confirm-button"
              >
                {t('sso.disconnect.confirm')}
              </Button>
            </ModalFooter>
          </>
        )}
      </StandardModal>
    </div>
  );
}
