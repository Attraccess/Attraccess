import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Accordion, Spinner } from '@heroui/react';
import { Settings2Icon } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { type FirstTimeSetupStatusDto, UseGetFirstTimeSetupStatusKeyFn } from '@attraccess/react-query-client';
import { AppSettingsForm } from '../settings/forms/AppSettingsForm';
import { SmtpSettingsForm } from '../settings/forms/SmtpSettingsForm';
import { SetupLoadError } from './SetupLoadError';
import { CreateAdminStep } from './steps/CreateAdminStep';
import { LicenseStep } from './steps/LicenseStep';
import { VerifyEmailStep } from './steps/VerifyEmailStep';
import { useSetupStatus } from './useSetupStatus';
import { WizardStep } from './WizardStep';
import en from './en.json';
import de from './de.json';

const WIZARD_STEPS = ['step-1', 'step-2', 'step-3', 'step-4', 'step-5'] as const;
type WizardStepKey = (typeof WIZARD_STEPS)[number];

export function FirstTimeSetupPage() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { status, isLanguageConfigured, isReady, hasFailed, isRetrying, retry } = useSetupStatus();
  const [chosenStep, setChosenStep] = useState<WizardStepKey | null>(null);
  const hasSeenSetupAvailable = useRef(false);
  /** The API reports the license only while the setup is available: an open wizard keeps the last answer. */
  const wasLicensed = useRef(false);
  const [localCompleted, setLocalCompleted] = useState({ url: false, smtp: false });
  const [licenseSkipped, setLicenseSkipped] = useState(false);
  /** The API refused a step because someone else created the administrator. */
  const [wasRefused, setWasRefused] = useState(false);

  if (status?.available) {
    hasSeenSetupAvailable.current = true;
    wasLicensed.current = status.stepsCompleted?.license ?? false;
  }

  const completed = status?.stepsCompleted;
  const hasAdmin = completed?.admin ?? false;
  const isFinished = completed?.adminEmailVerified ?? false;
  // The API replaces the administrator only while the setup is available; otherwise a second account would be created.
  const canCorrectAdmin = hasAdmin && !isFinished && !!status?.available;

  // The language is stored with the address; the address alone may come from the domain of the device.
  const urlDone = localCompleted.url || ((completed?.app ?? false) && isLanguageConfigured);
  const smtpDone = localCompleted.smtp || (completed?.smtp ?? false);
  // Only what the server says: a saved license stops being valid when the address changes afterwards.
  const licenseDone = wasLicensed.current;

  const firstMissingBeforeAdmin = [urlDone, smtpDone, licenseDone || licenseSkipped].indexOf(false);
  const isReadyForAdmin = firstMissingBeforeAdmin < 0;
  // The steps before the administrator cannot be stored any more once the account exists.
  const firstMissingStep = hasAdmin ? 'step-5' : isReadyForAdmin ? 'step-4' : WIZARD_STEPS[firstMissingBeforeAdmin];
  const isLocked: Record<WizardStepKey, boolean> = {
    'step-1': hasAdmin,
    'step-2': hasAdmin,
    'step-3': hasAdmin,
    // Creating the admin closes the setup endpoint and sends a mail with the address: the steps before come first.
    'step-4': hasAdmin ? !canCorrectAdmin : !isReadyForAdmin,
    'step-5': !hasAdmin,
  };
  // The open step can lock, for example when the address is confirmed elsewhere. The missing step opens instead.
  const openStep = chosenStep && !isLocked[chosenStep] ? chosenStep : firstMissingStep;
  useEffect(() => {
    if (isReady) setChosenStep(openStep);
  }, [isReady, openStep]);

  useEffect(() => {
    if (isReady && status && !status.available && !hasSeenSetupAvailable.current) navigate('/', { replace: true });
  }, [isReady, navigate, status]);

  // Steps can be opened in any order: the first missing one comes next, the administrator last.
  const openNextStep = (step: 'url' | 'smtp' | 'license') => {
    const done = { url: urlDone, smtp: smtpDone, license: licenseDone || licenseSkipped, [step]: true };
    const missing = [done.url, done.smtp, done.license].indexOf(false);
    setChosenStep(missing >= 0 ? WIZARD_STEPS[missing] : 'step-4');
  };
  const finishStep = (step: keyof typeof localCompleted) => {
    setLocalCompleted((prev) => ({ ...prev, [step]: true }));
    openNextStep(step);
  };
  // The step stays open work: it gets no check mark, and a reload asks again.
  const skipLicense = () => {
    setLicenseSkipped(true);
    openNextStep('license');
  };
  const finishAdmin = () => {
    setWasRefused(false);
    setChosenStep('step-5');
  };
  const showedLoadError = useRef(false);
  if (!isReady && hasFailed) showedLoadError.current = true;
  const page = useRef<HTMLDivElement>(null);
  // "Try again" is gone with the error page: keyboard and screen reader go on at the wizard.
  useEffect(() => {
    if (isReady && showedLoadError.current && document.activeElement === document.body) page.current?.focus();
  }, [isReady]);
  const handleSetupClosed = useCallback(async () => {
    setWasRefused(true);
    const queryKey = UseGetFirstTimeSetupStatusKeyFn();
    await queryClient.invalidateQueries({ queryKey });
    if (queryClient.getQueryData<FirstTimeSetupStatusDto>(queryKey)?.stepsCompleted.admin) setChosenStep('step-5');
  }, [queryClient]);

  if (!isReady) {
    if (hasFailed) return <SetupLoadError isRetrying={isRetrying} onRetry={retry} />;
    return (
      <div className="flex items-center gap-2 text-sm text-default-500">
        <Spinner />
        {t('loading')}
      </div>
    );
  }

  return (
    <div ref={page} tabIndex={-1} className="flex flex-col gap-6 max-w-3xl mx-auto outline-none">
      <PageHeader title={t('title')} subtitle={t('subtitle')} icon={<Settings2Icon size={20} />} />

      <Accordion
        variant="default"
        expandedKeys={[openStep]}
        onExpandedChange={(keys) => {
          const arr = [...keys];
          if (arr.length > 0) setChosenStep(arr[arr.length - 1] as WizardStepKey);
        }}
        className="w-full"
      >
        <WizardStep
          id="step-1"
          title={t('steps.app')}
          isDone={urlDone}
          isOpen={openStep === 'step-1'}
          isLocked={isLocked['step-1']}
        >
          <AppSettingsForm
            variant="wizard"
            endpoint="first-time-setup"
            onNext={() => finishStep('url')}
            onSetupClosed={handleSetupClosed}
          />
        </WizardStep>
        <WizardStep
          id="step-2"
          title={t('steps.smtp')}
          isDone={smtpDone}
          isOpen={openStep === 'step-2'}
          isLocked={isLocked['step-2']}
        >
          <SmtpSettingsForm
            variant="wizard"
            endpoint="first-time-setup"
            isStored={smtpDone}
            onNext={() => finishStep('smtp')}
            onSetupClosed={handleSetupClosed}
          />
        </WizardStep>
        {/* Without a license it stays open work after the administrator exists: from then on Settings adds one. */}
        <WizardStep
          id="step-3"
          title={t('steps.license')}
          isDone={licenseDone}
          isOpen={openStep === 'step-3'}
          isLocked={isLocked['step-3']}
        >
          <LicenseStep
            isLicensed={licenseDone}
            isActive={openStep === 'step-3'}
            url={status?.url}
            onSuccess={() => openNextStep('license')}
            onSkip={skipLicense}
            onSetupClosed={handleSetupClosed}
          />
        </WizardStep>
        <WizardStep
          id="step-4"
          title={t('steps.admin')}
          isDone={hasAdmin}
          isOpen={openStep === 'step-4'}
          isLocked={isLocked['step-4']}
        >
          <CreateAdminStep onSuccess={finishAdmin} isOverwrite={hasAdmin} onSetupClosed={handleSetupClosed} />
        </WizardStep>
        <WizardStep
          id="step-5"
          title={t('steps.verify')}
          isDone={isFinished}
          isOpen={openStep === 'step-5'}
          isLocked={isLocked['step-5']}
        >
          <VerifyEmailStep
            isFinished={isFinished}
            isActive={openStep === 'step-5'}
            wasRefused={wasRefused}
            onCorrectAdminDetails={canCorrectAdmin ? () => setChosenStep('step-4') : undefined}
          />
        </WizardStep>
      </Accordion>
    </div>
  );
}

export default FirstTimeSetupPage;
