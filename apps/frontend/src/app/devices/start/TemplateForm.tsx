import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useEffect, useRef, useState } from 'react';
import { issueText } from '../form/issues';
import { buildFromTemplate, defaultsOf, missingInputs } from './buildFromTemplate';
import type { DeviceTemplate } from './deviceTemplate';
import { TemplateInputField } from './TemplateInputField';
import { useStartTranslations } from './useStartTranslations';

interface TemplateFormProps<Definition, Draft> {
  template: DeviceTemplate<Definition>;
  /** The MQTT server the device is connected to, when it is known already: the question is left out then. */
  serverId?: string;
  /** The form of the template's kind, filled with what it built. */
  draftOf: (definition: Definition) => Draft;
  onBack: () => void;
  onFilled: (draft: Draft) => void;
}

/** Asks what a template needs to know and then hands over the filled form. */
export function TemplateForm<Definition, Draft>(props: Readonly<TemplateFormProps<Definition, Draft>>) {
  const { template, serverId, draftOf, onBack, onFilled } = props;
  const { t, language } = useStartTranslations();
  const [values, setValues] = useState(() => ({
    ...defaultsOf(template),
    ...(serverId === undefined
      ? {}
      : Object.fromEntries(template.inputs.filter(({ type }) => type === 'server').map(({ key }) => [key, serverId]))),
  }));
  const [missing, setMissing] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  // The button that led here is gone, and the focus with it.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const fill = () => {
    const open = missingInputs(template, values);
    setMissing(open);
    setProblem(null);
    if (open.length > 0) return;
    const built = buildFromTemplate(template, values, language, draftOf);
    if ('draft' in built) onFilled(built.draft);
    else setProblem(built.problem);
  };

  return (
    <div className="flex max-w-xl flex-col gap-4" data-cy="device-template-form">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">
        {template.name[language]}
      </h2>
      {template.inputs
        .filter(({ type }) => type !== 'server' || serverId === undefined)
        .map((input) => (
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
          {issueText({ message: problem }, language)}
        </StatusAlert>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onPress={onBack}>
          {t('back')}
        </Button>
        <Button variant="primary" onPress={fill} data-cy="device-template-continue">
          {t('template.continue')}
        </Button>
      </div>
    </div>
  );
}
