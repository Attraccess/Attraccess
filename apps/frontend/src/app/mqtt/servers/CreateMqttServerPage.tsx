import { Button, PageHeader } from '@attraccess/plugins-frontend-ui';
import {
  useMqttServersCreateOne,
  useMqttServersGetAllKey,
  type CreateMqttServerDto,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import { AdvancedFields } from './form/AdvancedFields';
import { ConnectionCard } from './form/ConnectionCard';
import { EditorSection } from './form/EditorSection';
import { LoginCard } from './form/LoginCard';
import { TlsCard } from './form/TlsCard';
import { WizardSteps } from './form/WizardSteps';
import { EMPTY_SERVER_FORM, isValidPort, type MqttServerFormValues } from './form/serverForm';
import { useConnectionTest } from './form/useConnectionTest';
import { useEditorTranslations } from './form/useEditorTranslations';
import { ConnectionTestResult } from './test/ConnectionTestResult';

const PREFIX = 'create-mqtt-server-form';
const LIST_PATH = '/devices/mqtt/servers';
const STEP_KEYS = ['address', 'login', 'test'] as const;

/** Adding an MQTT server: address, login, then a connection test before saving. */
export function CreateMqttServerPage() {
  const { t } = useEditorTranslations();
  const navigate = useNavigate();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [values, setValues] = useState<MqttServerFormValues>(EMPTY_SERVER_FORM);
  const test = useConnectionTest({ values });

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

  const isAddressValid = values.name.trim() !== '' && values.host.trim() !== '' && isValidPort(values.port);

  const next = () => {
    if (step === 0) {
      setShowErrors(true);
      if (!isAddressValid) return;
      setStep(1);
      return;
    }
    if (step === 1) {
      setStep(2);
      void test.run();
    }
  };

  const save = () => {
    const body: CreateMqttServerDto = { ...values, name: values.name.trim(), host: values.host.trim() };
    if (!body.password) delete body.password;
    create.mutate({ body });
  };

  const passed = test.result?.ok === true && !test.isOutdated;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 flex flex-col gap-6" data-cy="create-mqtt-server-page">
      <PageHeader noMargin title={t('wizard.title')} onBack={() => navigate(LIST_PATH)} />

      <WizardSteps
        labels={STEP_KEYS.map((key) => t(`wizard.steps.${key}`))}
        current={step}
        description={t('wizard.stepOf', { current: step + 1, total: STEP_KEYS.length })}
      />

      {step === 0 && (
        <>
          <ConnectionCard values={values} onChange={patch} showErrors={showErrors} dataCyPrefix={PREFIX} />
          <TlsCard values={values} onChange={patch} dataCyPrefix={PREFIX} />
        </>
      )}

      {step === 1 && (
        <>
          <LoginCard values={values} onChange={patch} dataCyPrefix={PREFIX} />
          <EditorSection id="advanced" title={t('sections.advanced')} data-cy={`${PREFIX}-advanced-section`}>
            <AdvancedFields values={values} onChange={patch} dataCyPrefix={PREFIX} />
          </EditorSection>
        </>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-4">
          <ConnectionTestResult test={test} data-cy="create-mqtt-server-test-result" />
          <p className="text-sm text-muted">{t('wizard.testHint')}</p>
          <p className="text-sm text-muted">{t('wizard.rabbitHint')}</p>
        </div>
      )}

      <div className="flex flex-wrap justify-between gap-3">
        <Button
          variant="secondary"
          onPress={step === 0 ? () => navigate(LIST_PATH) : () => setStep(step - 1)}
          data-cy={`${PREFIX}-back-button`}
        >
          {step === 0 ? t('wizard.cancel') : t('wizard.back')}
        </Button>

        <div className="flex gap-3">
          {step < 2 && (
            <Button variant="primary" onPress={next} data-cy={`${PREFIX}-next-button`}>
              {t('wizard.next')}
            </Button>
          )}
          {step === 2 && (
            <>
              <Button
                variant="secondary"
                onPress={() => void test.run()}
                isPending={test.isRunning}
                data-cy={`${PREFIX}-test-again-button`}
              >
                {t('wizard.testAgain')}
              </Button>
              <Button
                variant={passed ? 'primary' : 'secondary'}
                onPress={save}
                isPending={create.isPending}
                isDisabled={test.isRunning}
                data-cy={`${PREFIX}-save-button`}
              >
                {passed || test.isRunning || !test.result ? t('wizard.save') : t('wizard.saveAnyway')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
