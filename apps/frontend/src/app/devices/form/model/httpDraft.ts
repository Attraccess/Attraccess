import type { DraftAction, DraftDevice, DraftHeader, DraftItem, DraftState } from './draft';

// An HTTP device in the form: its addresses, and states and actions that go to them. It has no events and cannot say
// itself whether it is online.

export interface DraftLogin {
  type: 'none' | 'basic' | 'bearer';
  username: string;
  password: string | null;
  token: string | null;
  isPasswordStored: boolean;
  isTokenStored: boolean;
}

export interface DraftHttpConnection extends DraftItem {
  id: string;
  baseUrl: string;
  login: DraftLogin;
  headers: DraftHeader[];
}

/** Null `connectionId`: `path` is a full address of its own. */
export interface DraftHttpRequest {
  connectionId: string | null;
  method: string;
  path: string;
  headers: DraftHeader[];
  body: string;
}

export interface DraftHttpSource extends DraftHttpRequest {
  pollSeconds: number | null;
}

export type HttpDraftState = DraftState<DraftHttpSource>;
export type HttpDraftAction = DraftAction<DraftHttpRequest>;

export interface HttpDeviceDraft extends DraftDevice<DraftHttpSource, DraftHttpRequest> {
  connections: DraftHttpConnection[];
}
