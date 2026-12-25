import { useId, useState } from 'react';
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
} from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmableButton, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  DisconnectUserSsoData,
  GetUserSsoLinkResponse,
  useDisconnectUserSso,
} from '@attraccess/react-query-client';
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
}

/** Disconnects one user from SSO. Asks what happens to the roles from the provider when there are any. */
export function DisconnectSso({ userId, name, isSelf, isDisabledAccount, link }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const { roleName } = useRbacCatalogTranslations();
  const queryClient = useQueryClient();
  const { success, apiError } = useToastMessage();
  const [isOpen, setIsOpen] = useState(false);
  const [handling, setHandling] = useState<RoleHandling | null>(null);
  const refusalId = useId();
  const disconnect = useDisconnectUserSso();
  const once = useSingleFlight();

  const hasRoles = link.roles.length > 0;
  const choice = handling === 'delete' && link.deleteRolesRefusal ? null : handling;
  const blocked = isSelf && !link.emailConfigured;
  const emailKey = isDisabledAccount ? 'disabled' : link.emailConfigured ? (isSelf ? 'emailSelf' : 'email') : 'noEmail';
  const message = [
    t(isSelf ? 'sso.disconnect.descriptionSelf' : 'sso.disconnect.description', { name }),
    link.providerDeleted ? null : t(isSelf ? 'sso.disconnect.sessionsSelf' : 'sso.disconnect.sessions'),
    t(`sso.disconnect.${emailKey}`),
  ]
    .filter(Boolean)
    .join(' ');

  const handleDisconnect = async () => {
    try {
      const result = await disconnect.mutateAsync({
        path: { id: userId },
        query: { roleHandling: hasRoles ? (choice ?? undefined) : undefined },
      });
      setIsOpen(false);
      success({
        title: t('sso.disconnect.success.title'),
        description: [
          t(`sso.disconnect.success.${result.emailSent ? 'emailSent' : isDisabledAccount ? 'disabled' : 'noEmail'}`),
          result.administratorKept ? t('sso.disconnect.success.administratorKept') : null,
        ]
          .filter(Boolean)
          .join(' '),
      });
    } catch (error) {
      apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api', fallbackKey: 'generic' });
    }
    // also after a refusal: the link or its roles changed meanwhile
    await queryClient.invalidateQueries();
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        {hasRoles ? (
          <Button
            variant="danger-soft"
            isDisabled={blocked}
            isPending={disconnect.isPending}
            onPress={() => {
              setHandling(null);
              setIsOpen(true);
            }}
            data-cy="user-sso-disconnect-button"
          >
            {t('sso.disconnect.button')}
          </Button>
        ) : (
          <ConfirmableButton
            label={t('sso.disconnect.button')}
            status="error"
            isDisabled={blocked}
            isPending={disconnect.isPending}
            buttonProps={{ variant: 'danger-soft' }}
            confirm={{
              title: t('sso.disconnect.title'),
              message,
              confirmLabel: t('sso.disconnect.confirm'),
              cancelLabel: t('sso.disconnect.cancel'),
              confirmDataCy: 'user-sso-disconnect-confirm-button',
            }}
            onConfirm={() => once(handleDisconnect)}
            data-cy="user-sso-disconnect-button"
          />
        )}
      </div>
      {blocked ? <p className="text-xs text-default-500">{t('sso.disconnect.selfNoEmail')}</p> : null}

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
                  <Alert status="warning">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Description id={refusalId}>
                        {t(`sso.disconnect.refusal.${link.deleteRolesRefusal}`)}
                      </Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}
                <RadioGroup value={choice} onChange={(value) => setHandling(value as RoleHandling)}>
                  <Label className="sr-only">{t('sso.disconnect.roles.label')}</Label>
                  {HANDLINGS.map((option) => {
                    const refused = option === 'delete' && !!link.deleteRolesRefusal;
                    return (
                      <Radio
                        key={option}
                        value={option}
                        isDisabled={refused}
                        aria-describedby={refused ? refusalId : undefined}
                        data-cy={`user-sso-disconnect-roles-${option}`}
                      >
                        <Radio.Content>
                          <Radio.Control>
                            <Radio.Indicator />
                          </Radio.Control>
                          <Label>{t(`sso.disconnect.roles.${option}.label`)}</Label>
                        </Radio.Content>
                        <Description>{t(`sso.disconnect.roles.${option}.description`)}</Description>
                      </Radio>
                    );
                  })}
                </RadioGroup>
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
