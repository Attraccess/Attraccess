import { HeadersEditor } from '../fields/HeadersEditor';
import type { DraftHttpSource } from '../model/httpDraft';
import type { SourceFieldsProps } from './itemParts';

/** The headers sent when a state of an HTTP device is asked for. */
export function HttpSourceHeaders({ path, source, onChange }: Readonly<SourceFieldsProps<DraftHttpSource>>) {
  return (
    <HeadersEditor
      path={`${path}.headers`}
      headers={source.headers}
      onChange={(headers) => onChange({ ...source, headers })}
    />
  );
}
