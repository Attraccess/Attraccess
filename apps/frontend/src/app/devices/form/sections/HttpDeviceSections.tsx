import type { DraftSectionsProps } from '../DeviceForm';
import { HttpConnectionsContext } from '../fields/HttpConnectionsContext';
import { changerOf } from '../model/changerOf';
import type { HttpDeviceDraft } from '../model/httpDraft';
import { ActionsSection } from './ActionsSection';
import { DeviceSection } from './DeviceSection';
import { HttpConnectionSection } from './HttpConnectionSection';
import { httpActionParts, httpStateParts } from './httpParts';
import { StatesSection } from './StatesSection';

/** What an HTTP device is made of: its address, what is read from it and what it can be told to do. */
export function HttpDeviceSections({ draft, change }: Readonly<DraftSectionsProps<HttpDeviceDraft>>) {
  const changeOf = changerOf(change);
  return (
    <HttpConnectionsContext value={draft.connections}>
      <DeviceSection draft={draft} onChange={(patch) => change((all) => ({ ...all, ...patch }))} />
      <HttpConnectionSection draft={draft} onChange={changeOf('connections')} />
      <StatesSection
        states={draft.states}
        actions={draft.actions}
        onChange={changeOf('states')}
        parts={httpStateParts(draft.connections)}
      />
      <ActionsSection
        actions={draft.actions}
        states={draft.states}
        onChange={changeOf('actions')}
        parts={httpActionParts(draft.connections)}
      />
    </HttpConnectionsContext>
  );
}
