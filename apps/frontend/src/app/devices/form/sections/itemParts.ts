import type { ComponentType } from 'react';
import type { DraftArgument, DraftState } from '../model/draft';
import type { RequestRewriter } from '../model/withArgument';
import type { SuggestionSource } from '../samples/suggestions';

// What a kind of device puts into the shared States and Actions sections: the fields of its own sources and requests.
// HttpDeviceSections and MqttDeviceSections pass theirs, so the shared sections never ask which kind they show.

export interface SourceFieldsProps<Source> {
  /** Where the source is in the definition, such as `states.0.source`. */
  path: string;
  source: Source;
  onChange: (source: Source) => void;
}

export interface StateParts<Source> {
  newSource: () => Source;
  /** Where the value comes from, right under the name. */
  SourceFields: ComponentType<SourceFieldsProps<Source>>;
  /** Further fields of the source among the other settings most states do without. */
  MoreFields: ComponentType<SourceFieldsProps<Source>>;
  /** Below those settings, such as headers. */
  MoreBelow?: ComponentType<SourceFieldsProps<Source>>;
  /** The places of those fields inside a state, such as `source.pollSeconds`: they open when the API reports one. */
  morePaths: readonly string[];
  /** What the place and the texts of a state suggest from; left out where nothing is heard. */
  pathSource?: (state: DraftState<Source>) => SuggestionSource;
  valueSource?: (state: DraftState<Source>) => SuggestionSource;
  /** Reading a state waits for the device's next message, which may take a while. */
  waitsForMessage: boolean;
}

export interface RequestFieldsProps<Request> {
  /** Where the request is in the definition, such as `actions.0.request`. */
  path: string;
  request: Request;
  /** The inputs of the action that can be inserted. */
  inputs: readonly DraftArgument[];
  onChange: (request: Request) => void;
}

export interface ActionParts<Request> {
  newRequest: () => Request;
  /** What is sent, right under the name. */
  RequestFields: ComponentType<RequestFieldsProps<Request>>;
  /** Further fields of the request among the other settings most actions do without. */
  MoreFields: ComponentType<RequestFieldsProps<Request>>;
  /** The places of those fields inside an action, such as `request.headers`. */
  morePaths: readonly string[];
  /** Rewrites where a request uses an input whose key changed. */
  rewritten: RequestRewriter<Request>;
  /** Says where the inputs of an action can be inserted. */
  inputsIntro: string;
}
