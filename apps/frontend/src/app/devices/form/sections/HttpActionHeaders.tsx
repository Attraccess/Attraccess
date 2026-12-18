import { HeadersEditor } from '../fields/HeadersEditor';
import type { DraftHttpRequest } from '../model/httpDraft';
import type { RequestFieldsProps } from './itemParts';

/** The headers an action of an HTTP device sends; inputs can be inserted into their values. */
export function HttpActionHeaders({ path, request, inputs, onChange }: Readonly<RequestFieldsProps<DraftHttpRequest>>) {
  return (
    <HeadersEditor
      path={`${path}.headers`}
      headers={request.headers}
      inputs={inputs}
      onChange={(headers) => onChange({ ...request, headers })}
    />
  );
}
