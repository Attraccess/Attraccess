import { useId } from 'react';
import { Alert } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { DeleteOneSsoProviderData, GetSsoProviderRoleImpactResponse } from '@attraccess/react-query-client';
import { ChoiceRadioGroup } from '../../../components/ChoiceRadioGroup';
import { keptReasonLines } from './keptReasonLines';
import en from './en.json';
import de from './de.json';

export type UserHandling = NonNullable<NonNullable<DeleteOneSsoProviderData['query']>['userHandling']>;

interface Props {
  impact: GetSsoProviderRoleImpactResponse;
  value: UserHandling | null;
  onChange: (value: UserHandling) => void;
  /** A reload refused deleting the users after it was chosen: announce why. */
  takenBack: boolean;
}

/** What deleting the provider means for the users who sign in with it, and the question what happens to them. */
export function DeleteSSOProviderUsers({ impact, value, onChange, takenBack }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const refusalId = useId();
  const keptLines = keptReasonLines(impact.keptUsers, t);
  const selfLockout = impact.ownAccountLinked && !impact.emailConfigured;

  return (
    <>
      <p data-cy="sso-provider-delete-linked">{t('deleteModal.users.linked', { count: impact.linkedUserCount })}</p>

      {selfLockout ? (
        <Alert status="danger" role="alert" data-cy="sso-provider-delete-self-lockout">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t('deleteModal.users.selfLockout')}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : (
        <>
          {impact.ownAccountLinked ? (
            <Alert status="warning" data-cy="sso-provider-delete-own-account">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>{t('deleteModal.users.ownAccount')}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
          {impact.emailConfigured ? null : (
            <Alert status="warning" data-cy="sso-provider-delete-no-email">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>{t('deleteModal.users.noEmail')}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}
          {impact.mayDeleteUsers ? null : (
            <Alert status="warning" role={takenBack ? 'alert' : undefined}>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description id={refusalId}>{t('deleteModal.users.missingUserDelete')}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}
          <ChoiceRadioGroup<UserHandling>
            label={t('deleteModal.users.choiceLabel')}
            value={value}
            onChange={onChange}
            dataCyPrefix="sso-provider-delete-users"
            options={[
              {
                value: 'keep',
                label: t('deleteModal.users.keep.label'),
                description: t(
                  impact.emailConfigured
                    ? 'deleteModal.users.keep.description'
                    : 'deleteModal.users.keep.descriptionNoEmail',
                ),
              },
              {
                value: 'delete',
                label: t('deleteModal.users.delete.label'),
                description: t('deleteModal.users.delete.description'),
                refusedBy: impact.mayDeleteUsers ? undefined : refusalId,
              },
            ]}
          />
        </>
      )}

      {value === 'delete' && !selfLockout ? (
        <Alert status="danger" role="alert" data-cy="sso-provider-delete-users-summary">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              <span className="block">
                {impact.deletableUserCount > 0
                  ? t('deleteModal.users.willDelete', { count: impact.deletableUserCount })
                  : t('deleteModal.users.willDeleteNone')}
              </span>
              {keptLines.map((line) => (
                <span className="block" key={line}>
                  {line}
                </span>
              ))}
              {keptLines.length > 0 ? (
                <span className="block">
                  {t(impact.emailConfigured ? 'deleteModal.users.keptEmail' : 'deleteModal.users.keptNoEmail')}
                </span>
              ) : null}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
    </>
  );
}
