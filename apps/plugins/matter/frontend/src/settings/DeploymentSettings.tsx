import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, Input, Label, TextArea, TextField } from '@heroui/react';
import type { ConnectionSettings } from '../api';
import { MatterTerm } from '../glossary/MatterTerm';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';

/**
 * The connection settings when the deployment provides them (`MATTER_SIDECAR_URL` and the token in Attraccess's
 * environment): shown read-only with the reason, Save, Replace and Remove disabled. Nothing secret is shown; the CA
 * certificate, when one comes from a file, is public.
 */
export function DeploymentSettings({
  settings,
  explainSidecar = false,
}: Readonly<{ settings: ConnectionSettings; explainSidecar?: boolean }>) {
  const { t } = useMatterTranslations();
  // Settings with a problem are not used, so no trust is claimed for them.
  const trust = settings.deploymentProblem ? null : settings.deploymentTrust;
  return (
    <section className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-settings-deployment">
      <div className="mt:flex mt:items-center mt:gap-1">
        <h2 className="mt:text-lg mt:font-semibold">{t('form.title')}</h2>
        {!explainSidecar && <MatterTerm term="sidecar" />}
      </div>
      {explainSidecar && <TermExplanation term="sidecar" className="mt:text-muted" />}
      <StatusAlert status="accent" title={t('form.deployment.title')} data-cy="matter-settings-deployment-notice">
        {t('form.deployment.text')}
      </StatusAlert>
      {settings.deploymentProblem && (
        <StatusAlert status="danger" title={t('form.deployment.problem')} data-cy="matter-settings-deployment-problem">
          {settings.deploymentProblem}
        </StatusAlert>
      )}
      <TextField value={settings.url ?? ''} isReadOnly className="mt:w-full">
        <Label>{t('form.url')}</Label>
        <Input data-cy="matter-url-readonly" />
        <Description>{t('form.deployment.urlDescription')}</Description>
      </TextField>
      {settings.caCertificate && (
        <TextField value={settings.caCertificate} isReadOnly className="mt:w-full">
          <Label>{t('form.deployment.ca')}</Label>
          <TextArea rows={5} spellCheck={false} data-cy="matter-ca-readonly" />
          <Description>{t('form.deployment.caDescription')}</Description>
        </TextField>
      )}
      <div className="mt:flex mt:flex-wrap mt:items-center mt:justify-between mt:gap-2">
        <span data-cy="matter-credential-deployment">
          {t('form.credential')}:{' '}
          {settings.credentialConfigured ? t('form.deployment.credential') : t('form.deployment.credentialMissing')}
        </span>
        <Button variant="secondary" isDisabled data-cy="matter-replace-credential">
          {t('form.replace')}
        </Button>
      </div>
      {trust && <p data-cy="matter-trust-deployment">{t(`form.deployment.trust.${trust}`)}</p>}
      <div className="mt:flex mt:flex-wrap mt:gap-2">
        <Button isDisabled data-cy="matter-save">
          {t('form.save')}
        </Button>
        <Button variant="danger-soft" isDisabled data-cy="matter-remove">
          {t('form.remove')}
        </Button>
      </div>
    </section>
  );
}
