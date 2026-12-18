import type { SuggestionSource } from '../samples/suggestions';
import { SuggestingTextInput, type SuggestingTextInputProps } from './SuggestingTextInput';
import { TextInput } from './TextInput';

interface MaybeSuggestingTextInputProps extends Omit<SuggestingTextInputProps, 'source' | 'inputRef'> {
  /** What it suggests from live MQTT messages; leave it out where nothing is heard, as for an HTTP device. */
  source: SuggestionSource | undefined;
}

/** A field shared by both device kinds: it suggests from live messages for an MQTT device, and is plain otherwise. */
export function MaybeSuggestingTextInput({ source, ...field }: Readonly<MaybeSuggestingTextInputProps>) {
  return source ? <SuggestingTextInput {...field} source={source} /> : <TextInput {...field} />;
}
