import { ConfigurationRevisions } from '../configuration/ConfigurationRevisions';
import { readMetadata } from '../configuration/model';
import { useDraftQuery } from '../api/queries';

/** The revision history of a controller, with the names and presets of its current draft. */
export function ControllerRevisions({ controllerId }: { controllerId: number }) {
  const draft = useDraftQuery(controllerId);
  return (
    <ConfigurationRevisions
      controllerId={controllerId}
      metadata={readMetadata(draft.data?.presetProvenance ?? null)}
      disabled={!draft.isSuccess}
    />
  );
}
