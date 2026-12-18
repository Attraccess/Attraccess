import type { DraftHttpConnection, DraftHttpRequest, DraftHttpSource } from '../model/httpDraft';
import { newHttpRequest, newHttpSource, rewrittenHttpRequest } from '../model/httpItems';
import { HttpActionHeaders } from './HttpActionHeaders';
import { HttpActionRequestFields } from './HttpActionRequestFields';
import { HttpPollField } from './HttpPollField';
import { HttpSourceHeaders } from './HttpSourceHeaders';
import { HttpStateSourceFields } from './HttpStateSourceFields';
import type { ActionParts, StateParts } from './itemParts';

/** States of an HTTP device are asked for over its first address; nothing suggests from live messages. */
export const httpStateParts = (connections: readonly DraftHttpConnection[]): StateParts<DraftHttpSource> => ({
  newSource: () => newHttpSource(connections),
  SourceFields: HttpStateSourceFields,
  MoreFields: HttpPollField,
  MoreBelow: HttpSourceHeaders,
  morePaths: ['source.pollSeconds', 'source.headers'],
  waitsForMessage: false,
});

/** Actions of an HTTP device send a request, to its first address when it is new. */
export const httpActionParts = (connections: readonly DraftHttpConnection[]): ActionParts<DraftHttpRequest> => ({
  newRequest: () => newHttpRequest(connections),
  RequestFields: HttpActionRequestFields,
  MoreFields: HttpActionHeaders,
  morePaths: ['request.headers'],
  rewritten: rewrittenHttpRequest,
  inputsIntro: 'actions.inputsIntroHttp',
});
