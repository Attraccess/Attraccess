import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftArgument, DraftHeader } from '../model/draft';
import { newHeader } from '../model/httpItems';
import { useFormTranslations } from '../useFormTranslations';
import { SecretInput } from './SecretInput';
import { TemplateInput } from './TemplateInput';
import { TextInput } from './TextInput';

const NO_INPUTS: DraftArgument[] = [];

interface HeadersEditorProps {
  /** Where the headers are in the definition. */
  path: string;
  headers: readonly DraftHeader[];
  onChange: (headers: DraftHeader[]) => void;
  inputs?: readonly DraftArgument[];
}

export function HeadersEditor({ path, headers, onChange, inputs = NO_INPUTS }: Readonly<HeadersEditorProps>) {
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const change = (uid: string, patch: Partial<DraftHeader>) =>
    onChange(headers.map((header) => (header.uid === uid ? { ...header, ...patch } : header)));

  return (
    <fieldset className="flex flex-col items-start gap-3">
      <legend className="mb-1 text-sm font-medium">{t('http.headers')}</legend>
      {headers.map((header, index) => {
        const at = `${path}.${index}`;
        const { uid, name, value, secret, isStored } = header;
        return (
          <div key={uid} className="grid w-full items-start gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
            <TextInput
              path={`${at}.name`}
              label={t('http.headerName')}
              value={name}
              onChange={(next) => change(uid, { name: next })}
            />
            {secret ? (
              <SecretInput
                path={`${at}.value`}
                label={t('http.headerValue')}
                value={value}
                isStored={isStored}
                onChange={(next) => change(uid, { value: next })}
              />
            ) : (
              <TemplateInput
                path={`${at}.value`}
                label={t('http.headerValue')}
                value={value ?? ''}
                inputs={inputs}
                onChange={(next) => change(uid, { value: next })}
              />
            )}
            <LabeledSwitch
              className="sm:mt-8"
              isSelected={secret}
              // What was entered as a secret is not shown just because the switch was turned off.
              onChange={(next) => change(uid, { secret: next, value: next ? (value ?? '') : '', isStored: false })}
            >
              {t('http.headerSecret')}
            </LabeledSwitch>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className="sm:mt-6"
              aria-label={t('http.removeHeader', { name: name || index + 1 })}
              onPress={() => {
                clearIssues();
                onChange(headers.filter((item) => item.uid !== uid));
              }}
            >
              <Trash2Icon className="size-4" />
            </Button>
          </div>
        );
      })}
      <Button size="sm" variant="secondary" onPress={() => onChange([...headers, newHeader()])}>
        <PlusIcon className="size-4" />
        {t('http.addHeader')}
      </Button>
    </fieldset>
  );
}
