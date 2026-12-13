import type { CustomDeviceTemplate } from '@attraccess/application-models';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { issueText } from '../form/issues';
import type { DeviceDraft } from '../form/model/draft';
import { buildFromTemplate, defaultsOf, missingInputs } from './buildFromTemplate';
import { TemplateInputField } from './TemplateInputField';
import { useStartTranslations } from './useStartTranslations';

interface TemplateFormProps {
  template: CustomDeviceTemplate;
  onBack: () => void;
  onFilled: (draft: DeviceDraft) => void;
}

/** Asks what a template needs to know and then hands over the filled form. */
export function TemplateForm({ template, onBack, onFilled }: Readonly<TemplateFormProps>) {
  const { t, language } = useStartTranslations();
  const [values, setValues] = useState(() => defaultsOf(template));
  const [missing, setMissing] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const fill = () => {
    const open = missingInputs(template, values);
    setMissing(open);
    setProblem(null);
    if (open.length > 0) return;
    const built = buildFromTemplate(template, values, language);
    if ('draft' in built) onFilled(built.draft);
    else setProblem(built.problem);
  };

  return (
    <div className="flex max-w-xl flex-col gap-4" data-cy="device-template-form">
      <h2 className="text-lg font-semibold">{template.name[language]}</h2>
      {template.inputs.map((input) => (
        <TemplateInputField
          key={input.key}
          input={input}
          value={values[input.key]}
          isMissing={missing.includes(input.key)}
          onChange={(value) => {
            setMissing((keys) => keys.filter((key) => key !== input.key));
            setValues((all) => ({ ...all, [input.key]: value }));
          }}
        />
      ))}
      {problem !== null && (
        <StatusAlert status="danger" title={t('template.invalid')}>
          {issueText(problem, language)}
        </StatusAlert>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onPress={onBack}>
          {t('template.back')}
        </Button>
        <Button variant="primary" onPress={fill} data-cy="device-template-continue">
          {t('template.continue')}
        </Button>
      </div>
    </div>
  );
}
