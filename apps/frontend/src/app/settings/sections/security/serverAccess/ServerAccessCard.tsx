import { FieldError, Input, Spinner, TextArea, TextField } from '@heroui/react';
import { StatusAlert, StringListField, useTranslations } from '@attraccess/plugins-frontend-ui';
import { SettingsNumberRow } from '../../../components/SettingsNumberRow';
import { SettingsRow } from '../../../components/SettingsRow';
import { fromShownUnit, MS_PER_DAY, SERVER_SETTING_LIMITS, toShownUnit } from '../../../serverSettings';
import { SubHeading } from '../components/SubHeading';
import { splitRangeInput } from '../networkRestriction/networkRange';
import { ServerAccessDrafts } from '../useServerAccessDrafts';
import { exactOrigin } from './exactOrigin';
import en from './en.json';
import de from './de.json';

const MAX_TRUSTED_ORIGINS = 100;
const MCP_CLIENTS_EXAMPLE =
  '[{ "client_id": "my-app", "client_name": "My App", "redirect_uris": ["https://app.example.com/callback"] }]';

interface ServerAccessCardProps {
  drafts: ServerAccessDrafts;
}

/**
 * Settings → Security → Connections: which websites, proxies and MCP clients the server accepts, and how long a browser
 * keeps the sign-in cookie. Saving and discarding go through the section's single save bar.
 */
export function ServerAccessCard({ drafts }: Readonly<ServerAccessCardProps>) {
  const { t } = useTranslations({ en, de });
  const { saved, shown, change, mcpProblem, isSaving } = drafts;

  if (drafts.isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner size="sm" />
        {t('loading')}
      </div>
    );
  }
  if (!saved || !shown) return <StatusAlert status="danger">{t('loadFailed')}</StatusAlert>;

  return (
    <section className="flex flex-col gap-4" data-testid="server-access-card">
      <SubHeading title={t('heading')} description={t('description')} />

      <div className="flex flex-col">
        <SettingsRow stacked label={t('origins.label')} hint={t('origins.hint')}>
          <div className="w-full">
            <StringListField
              isLabelHidden
              label={t('origins.label')}
              placeholder="https://intranet.example.com"
              emptyHint={t('origins.empty')}
              values={shown.trustedOrigins}
              onChange={(trustedOrigins) => change({ trustedOrigins })}
              parseEntries={splitRangeInput}
              validateEntry={(entry) => (exactOrigin(entry) ? null : t('origins.invalid', { entry }))}
              isSameEntry={(a, b) => exactOrigin(a) === exactOrigin(b)}
              maxEntries={MAX_TRUSTED_ORIGINS}
              isDisabled={isSaving}
              data-cy="trusted-origin-input"
            />
          </div>
        </SettingsRow>

        <SettingsRow stacked hintId="trust-proxy-hint" label={t('trustProxy.label')} hint={t('trustProxy.hint')}>
          <div className="flex w-full flex-col gap-2">
            <TextField
              fullWidth
              aria-label={t('trustProxy.label')}
              aria-describedby="trust-proxy-hint"
              value={shown.trustProxy}
              maxLength={4096}
              isDisabled={isSaving}
              isInvalid={drafts.isTrustProxyInvalid}
              validationBehavior="aria"
              onChange={(trustProxy) => change({ trustProxy })}
            >
              <Input fullWidth placeholder={t('trustProxy.placeholder')} />
              <FieldError>{t('trustProxy.invalid')}</FieldError>
            </TextField>
            <StatusAlert status="warning">{t('trustProxy.warning')}</StatusAlert>
          </div>
        </SettingsRow>

        <SettingsNumberRow
          label={t('cookieAge.label')}
          hint={t('cookieAge.hint')}
          value={toShownUnit(shown.sessionCookieMaxAgeMs, MS_PER_DAY)}
          maxValue={SERVER_SETTING_LIMITS.sessionCookieMaxAgeMs.max / MS_PER_DAY}
          error={drafts.isCookieAgeInvalid ? t('cookieAge.invalid') : null}
          isDisabled={isSaving}
          onChange={(days) =>
            change({ sessionCookieMaxAgeMs: fromShownUnit(days, MS_PER_DAY, saved.sessionCookieMaxAgeMs) })
          }
        />

        <SettingsRow stacked hintId="mcp-clients-hint" label={t('mcpClients.label')} hint={t('mcpClients.hint')}>
          <TextField
            fullWidth
            aria-label={t('mcpClients.label')}
            aria-describedby="mcp-clients-hint"
            value={shown.mcpOauthClients}
            maxLength={65536}
            isDisabled={isSaving}
            isInvalid={mcpProblem !== null}
            validationBehavior="aria"
            onChange={(mcpOauthClients) => change({ mcpOauthClients })}
          >
            <TextArea fullWidth rows={5} className="font-mono" placeholder={MCP_CLIENTS_EXAMPLE} spellCheck={false} />
            <FieldError>{mcpProblem && t(`mcpClients.problem.${mcpProblem}`)}</FieldError>
          </TextField>
        </SettingsRow>
      </div>

      {drafts.error !== null && (
        <StatusAlert status="danger" data-cy="server-access-error">
          {drafts.error}
        </StatusAlert>
      )}
    </section>
  );
}
