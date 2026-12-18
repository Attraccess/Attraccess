import { HttpRequestFields } from '../fields/HttpRequestFields';
import type { DraftHttpSource } from '../model/httpDraft';
import type { SourceFieldsProps } from './itemParts';

/** Where a state of an HTTP device comes from: an address that is asked again and again. */
export function HttpStateSourceFields({ path, source, onChange }: Readonly<SourceFieldsProps<DraftHttpSource>>) {
  return <HttpRequestFields path={path} request={source} onChange={(patch) => onChange({ ...source, ...patch })} />;
}
