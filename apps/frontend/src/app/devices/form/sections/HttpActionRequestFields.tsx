import { HttpRequestFields } from '../fields/HttpRequestFields';
import type { DraftHttpRequest } from '../model/httpDraft';
import type { RequestFieldsProps } from './itemParts';

/** What an action of an HTTP device sends: a request to an address. */
export function HttpActionRequestFields(props: Readonly<RequestFieldsProps<DraftHttpRequest>>) {
  const { path, request, inputs, onChange } = props;
  return (
    <HttpRequestFields
      path={path}
      request={request}
      inputs={inputs}
      onChange={(patch) => onChange({ ...request, ...patch })}
    />
  );
}
