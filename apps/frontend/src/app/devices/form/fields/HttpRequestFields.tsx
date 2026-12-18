import { CUSTOM_DEVICE_HTTP_METHODS } from '@attraccess/application-models';
import type { DraftArgument } from '../model/draft';
import type { DraftHttpRequest } from '../model/httpDraft';
import { useFormTranslations } from '../useFormTranslations';
import { HttpConnectionSelect } from './HttpConnectionSelect';
import { SelectInput } from './SelectInput';
import { TemplateInput } from './TemplateInput';

const NO_INPUTS: DraftArgument[] = [];
const WITHOUT_CONTENT = ['GET', 'HEAD'];

interface HttpRequestFieldsProps {
  path: string;
  request: DraftHttpRequest;
  onChange: (patch: Partial<DraftHttpRequest>) => void;
  inputs?: readonly DraftArgument[];
}

/**
 * What is asked for over HTTP, and of which address of the device or of a full address. Headers are under the settings
 * most devices do without.
 */
export function HttpRequestFields({ path, request, onChange, inputs = NO_INPUTS }: Readonly<HttpRequestFieldsProps>) {
  const { t } = useFormTranslations();
  const { method, connectionId, body } = request;
  const hasConnection = connectionId !== null;
  // A saved device may use a method of its own; it stays on offer.
  const methods = Array.from(new Set<string>([...CUSTOM_DEVICE_HTTP_METHODS, method]));
  return (
    <>
      <HttpConnectionSelect
        path={`${path}.connectionId`}
        value={connectionId}
        onChange={(next) => onChange({ connectionId: next })}
      />
      <div className="grid items-start gap-4 sm:grid-cols-[10rem_1fr]">
        <SelectInput
          path={`${path}.method`}
          label={t('http.method')}
          value={method}
          items={methods.map((key) => ({ key, label: key }))}
          onChange={(next) => onChange({ method: next })}
        />
        <TemplateInput
          path={`${path}.path`}
          label={t(hasConnection ? 'http.path' : 'http.fullAddress')}
          description={t(hasConnection ? 'http.pathHint' : 'http.fullAddressHint')}
          value={request.path}
          inputs={inputs}
          onChange={(next) => onChange({ path: next })}
        />
      </div>
      {(!WITHOUT_CONTENT.includes(method) || body !== '') && (
        <TemplateInput
          path={`${path}.body`}
          label={t('http.body')}
          value={body}
          inputs={inputs}
          isMultiline
          onChange={(next) => onChange({ body: next })}
        />
      )}
    </>
  );
}
