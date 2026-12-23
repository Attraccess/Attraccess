import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Accordion,
  AccordionItem,
  AccordionHeading,
  AccordionTrigger,
  AccordionPanel,
  AccordionBody,
  Spinner,
} from '@heroui/react';
import { CheckCircle2Icon, Settings2Icon } from 'lucide-react';
import { AppSettingsForm } from '../settings/forms/AppSettingsForm';
import { SmtpSettingsForm } from '../settings/forms/SmtpSettingsForm';
import { CreateAdminStep } from './steps/CreateAdminStep';
import { LicenseStep } from './steps/LicenseStep';
import { VerifyEmailStep } from './steps/VerifyEmailStep';
import en from './en.json';
import de from './de.json';
import { useGetFirstTimeSetupStatus, useGetSystemLanguage } from '@attraccess/react-query-client';

const WIZARD_STEPS = ['step-1', 'step-2', 'step-3', 'step-4', 'step-5'] as const;
type WizardStepKey = (typeof WIZARD_STEPS)[number];

export function FirstTimeSetupPage() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState<WizardStepKey>(WIZARD_STEPS[0]);
  const hasInitializedStep = useRef(false);
  const hasSeenSetupAvailable = useRef(false);
  const [localCompleted, setLocalCompleted] = useState({ url: false, smtp: false, license: false });

  const { data: setupStatus, isLoading: isCheckingSetup } = useGetFirstTimeSetupStatus();
  const { data: systemLanguage } = useGetSystemLanguage();

  if (setupStatus?.available) {
    hasSeenSetupAvailable.current = true;
  }

  const stepCompleted = useMemo(() => {
    const s = setupStatus?.stepsCompleted;
    const serverApp = s?.app ?? false;
    const smtpDone = localCompleted.smtp || (s?.smtp ?? false);
    const adminDone = s?.admin ?? false;
    const adminEmailVerified = !!s?.adminEmailVerified;
    return [
      localCompleted.url || serverApp,
      smtpDone,
      localCompleted.license || serverApp,
      adminDone,
      adminEmailVerified,
    ] as const;
  }, [setupStatus?.stepsCompleted, localCompleted]);

  const firstIncompleteIndex = useMemo(() => {
    const i = stepCompleted.findIndex((done) => !done);
    return i >= 0 ? i : WIZARD_STEPS.length - 1;
  }, [stepCompleted]);

  useEffect(() => {
    if (!isCheckingSetup && setupStatus && !setupStatus.available && !hasSeenSetupAvailable.current) {
      navigate('/', { replace: true });
    }
  }, [isCheckingSetup, navigate, setupStatus]);

  useEffect(() => {
    if (isCheckingSetup || setupStatus === undefined || hasInitializedStep.current) {
      return;
    }
    hasInitializedStep.current = true;
    setCurrentStep(WIZARD_STEPS[firstIncompleteIndex]);
  }, [isCheckingSetup, firstIncompleteIndex, setupStatus]);

  // Steps can be opened in any order: the first missing one comes next, the administrator last.
  const finishStep = useCallback(
    (step: keyof typeof localCompleted) => {
      setLocalCompleted((prev) => ({ ...prev, [step]: true }));
      // After a reload the server reports the address and the license as one step. The language is stored with the
      // address; the address alone may come from the domain of the device.
      const urlDone = stepCompleted[0] || Boolean(systemLanguage?.configured);
      const done = { url: urlDone, smtp: stepCompleted[1], license: stepCompleted[2], [step]: true };
      const missing = [done.url, done.smtp, done.license].indexOf(false);
      setCurrentStep(missing >= 0 ? WIZARD_STEPS[missing] : 'step-4');
    },
    [systemLanguage?.configured, stepCompleted],
  );
  const finishUrl = useCallback(() => finishStep('url'), [finishStep]);
  const finishSmtp = useCallback(() => finishStep('smtp'), [finishStep]);
  const finishLicense = useCallback(() => finishStep('license'), [finishStep]);
  const goToStep4 = useCallback(() => setCurrentStep('step-4'), []);
  const goToStep5 = useCallback(() => setCurrentStep('step-5'), []);
  const adminEmailVerified = !!setupStatus?.stepsCompleted?.adminEmailVerified;
  const isAdminStepOverwrite = stepCompleted[3] && !adminEmailVerified;

  if (isCheckingSetup) {
    return (
      <div className="flex items-center gap-2 text-sm text-default-500">
        <Spinner />
        {t('loading')}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 max-w-3xl mx-auto">
      <PageHeader title={t('title')} subtitle={t('subtitle')} icon={<Settings2Icon size={20} />} />

      <Accordion
        variant="default"
        expandedKeys={[currentStep]}
        onExpandedChange={(keys) => {
          const arr = [...keys];
          if (arr.length > 0) setCurrentStep(arr[arr.length - 1] as WizardStepKey);
        }}
        className="w-full"
      >
        <AccordionItem key="step-1" id="step-1" aria-label={t('steps.app')}>
          <AccordionHeading>
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                {stepCompleted[0] && <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden />}
                {t('steps.app')}
              </span>
            </AccordionTrigger>
          </AccordionHeading>
          <AccordionPanel>
            <AccordionBody>
              <AppSettingsForm variant="wizard" endpoint="first-time-setup" onNext={finishUrl} />
            </AccordionBody>
          </AccordionPanel>
        </AccordionItem>
        <AccordionItem key="step-2" id="step-2" aria-label={t('steps.smtp')}>
          <AccordionHeading>
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                {stepCompleted[1] && <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden />}
                {t('steps.smtp')}
              </span>
            </AccordionTrigger>
          </AccordionHeading>
          <AccordionPanel>
            <AccordionBody>
              <SmtpSettingsForm variant="wizard" endpoint="first-time-setup" onNext={finishSmtp} />
            </AccordionBody>
          </AccordionPanel>
        </AccordionItem>
        <AccordionItem key="step-3" id="step-3" aria-label={t('steps.license')}>
          <AccordionHeading>
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                {stepCompleted[2] && <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden />}
                {t('steps.license')}
              </span>
            </AccordionTrigger>
          </AccordionHeading>
          <AccordionPanel>
            <AccordionBody>
              <LicenseStep onSuccess={finishLicense} />
            </AccordionBody>
          </AccordionPanel>
        </AccordionItem>
        {/* Creating the admin closes the setup endpoint and sends a mail with the address: the steps before come first. */}
        <AccordionItem
          key="step-4"
          id="step-4"
          aria-label={t('steps.admin')}
          isDisabled={!stepCompleted.slice(0, 3).every(Boolean) && !stepCompleted[3]}
        >
          <AccordionHeading>
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                {stepCompleted[3] && <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden />}
                {t('steps.admin')}
              </span>
            </AccordionTrigger>
          </AccordionHeading>
          <AccordionPanel>
            <AccordionBody>
              <CreateAdminStep onSuccess={goToStep5} isOverwrite={isAdminStepOverwrite} />
            </AccordionBody>
          </AccordionPanel>
        </AccordionItem>
        <AccordionItem key="step-5" id="step-5" aria-label={t('steps.verify')}>
          <AccordionHeading>
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                {stepCompleted[4] && <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden />}
                {t('steps.verify')}
              </span>
            </AccordionTrigger>
          </AccordionHeading>
          <AccordionPanel>
            <AccordionBody>
              <VerifyEmailStep onCorrectAdminDetails={goToStep4} />
            </AccordionBody>
          </AccordionPanel>
        </AccordionItem>
      </Accordion>
    </div>
  );
}

export default FirstTimeSetupPage;
