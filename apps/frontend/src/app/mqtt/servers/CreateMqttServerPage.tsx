import { Button, PageHeader } from '@attraccess/plugins-frontend-ui';
import { useMqttServersCreateOne, useMqttServersGetAllKey } from '@attraccess/react-query-client';
import { Form } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import { AdvancedFields } from './form/AdvancedFields';
import { isClientIdFormValid } from './form/clientIdForm';
import { ConnectionCard } from './form/ConnectionCard';
import { EditorSection } from './form/EditorSection';
import { focusFirstInvalid } from './form/focusFirstInvalid';
import { LoginCard } from './form/LoginCard';
import { TlsCard } from './form/TlsCard';
import { WizardSteps } from './form/WizardSteps';
import {
  EMPTY_SERVER_FORM,
  isConnectionFormValid,
  LIST_PATH,
  toServerBody,
  type MqttServerFormValues,
} from './form/serverForm';
import { useConnectionTest } from './form/useConnectionTest';
import { useEditorTranslations } from './form/useEditorTranslations';
import { ConnectionTestResult } from './test/ConnectionTestResult';

const PREFIX = 'create-mqtt-server-form';
const STEP_KEYS = ['address', 'login', 'test'] as const;
const LAST_STEP = STEP_KEYS.length - 1;

/** Adding an MQTT server: address, login, then a connection test before saving. */
export function CreateMqttServerPage() {
  const { t } = useEditorTranslations();
  const navigate = useNavigate();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [clientIdAttempts, setClientIdAttempts] = useState(0);
  const showClientIdErrors = clientIdAttempts > 0;
  const [values, setValues] = useState<MqttServerFormValues>(EMPTY_SERVER_FORM);
  const test = useConnectionTest({ values });
  const form = useRef<HTMLFormElement>(null);

  // The button that moved on may be gone with its step, and the focus with it: the new step's heading takes it.
  const heading = useRef<HTMLHeadingElement>(null);
  const focusedStep = useRef(step);
  useEffect(() => {
    if (focusedStep.current === step) return;
    focusedStep.current = step;
    heading.current?.focus();
  }, [step]);

  const create = useMqttServersCreateOne(undefined, {
    onSuccess: (server) => {
      toast.success({ title: t('wizard.created'), description: t('wizard.createdDesc') });
      queryClient.invalidateQueries({ queryKey: [useMqttServersGetAllKey] });
      navigate(`${LIST_PATH}/${server.id}`);
    },
    onError: (err: Error) => {
      toast.error({
        title: t('wizard.errorGeneric'),
        description: getApiErrorMessage(err) || t('wizard.failedToCreate'),
      });
    },
  });

  const patch = (change: Partial<MqttServerFormValues>) => setValues((previous) => ({ ...previous, ...change }));

  // Enter in a field of the first two steps submits the form, which moves on like Next.
  const next = () => {
    if (step === 0) {
      setShowErrors(true);
      if (!isConnectionFormValid(values)) return focusFirstInvalid(form.current);
      setStep(1);
      return;
    }
    if (step === 1) {
      setClientIdAttempts((count) => count + 1);
      if (!isClientIdFormValid(values)) return focusFirstInvalid(form.current);
      setStep(2);
      void test.run();
    }
  };

  function goBack() {
    if (step === 0) navigate(LIST_PATH);
    else setStep(step - 1);
  }

  const passed = test.result?.ok === true && !test.isOutdated;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 flex flex-col gap-6" data-cy="create-mqtt-server-page">
      <PageHeader noMargin title={t('wizard.title')} backTo={LIST_PATH} />

      <WizardSteps
        labels={STEP_KEYS.map((key) => t(`wizard.steps.${key}`))}
        current={step}
        label={t('wizard.stepsLabel')}
      />

      <Form
        ref={form}
        validationBehavior="aria"
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
        className="flex flex-col gap-6"
        data-cy={PREFIX}
      >
        <h2
          ref={heading}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
          data-cy={`${PREFIX}-step-heading`}
        >
          {t('wizard.stepHeading', {
            current: step + 1,
            total: STEP_KEYS.length,
            label: t(`wizard.steps.${STEP_KEYS[step]}`),
          })}
        </h2>

        {step === 0 && (
          <>
            <ConnectionCard values={values} onChange={patch} showErrors={showErrors} dataCyPrefix={PREFIX} />
            <TlsCard values={values} onChange={patch} dataCyPrefix={PREFIX} />
          </>
        )}

        {step === 1 && (
          <>
            <LoginCard values={values} onChange={patch} dataCyPrefix={PREFIX} />
            <EditorSection
              id="advanced"
              title={t('sections.advanced')}
              hasError={showClientIdErrors && !isClientIdFormValid(values)}
              attempt={clientIdAttempts}
              data-cy={`${PREFIX}-advanced-section`}
            >
              <AdvancedFields values={values} onChange={patch} showErrors={showClientIdErrors} dataCyPrefix={PREFIX} />
            </EditorSection>
          </>
        )}

        {step === LAST_STEP && (
          <div className="flex flex-col gap-4">
            <ConnectionTestResult
              result={test.result}
              requestError={test.requestError}
              isRunning={test.isRunning}
              isOutdated={test.isOutdated}
              data-cy="create-mqtt-server-test-result"
            />
            <p className="text-sm text-muted">{t('wizard.testHint')}</p>
          </div>
        )}

        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="secondary" onPress={goBack} data-cy={`${PREFIX}-back-button`}>
            {step === 0 ? t('wizard.cancel') : t('wizard.back')}
          </Button>

          <div className="flex gap-3">
            {step < LAST_STEP && (
              <Button type="submit" variant="primary" data-cy={`${PREFIX}-next-button`}>
                {t('wizard.next')}
              </Button>
            )}
            {step === LAST_STEP && (
              <>
                <Button
                  variant="secondary"
                  onPress={() => void test.run()}
                  isPending={test.isRunning}
                  data-cy={`${PREFIX}-test-again-button`}
                >
                  {t('wizard.testAgain')}
                </Button>
                {/* Never blocked: a broker may only be reachable later. Only a passed test makes it the main action. */}
                <Button
                  variant={passed ? 'primary' : 'secondary'}
                  onPress={() => create.mutate({ body: toServerBody(values) })}
                  isPending={create.isPending}
                  isDisabled={test.isRunning}
                  data-cy={`${PREFIX}-save-button`}
                >
                  {passed ? t('wizard.save') : t('wizard.saveAnyway')}
                </Button>
              </>
            )}
          </div>
        </div>
      </Form>
    </div>
  );
}
