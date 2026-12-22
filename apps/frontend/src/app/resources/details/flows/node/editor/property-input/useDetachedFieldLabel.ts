import { useId } from 'react';

interface Options {
  label: string;
  hideLabel?: boolean;
  hasDescription: boolean;
}

/**
 * Ties a label and a help shown above a field, outside its React Aria component, to the field: the label names it, the
 * help describes it, and a click on the label goes to the input that gets `inputProps`.
 */
export function useDetachedFieldLabel({ label, hideLabel, hasDescription }: Readonly<Options>) {
  const inputId = useId();
  const labelId = useId();
  const descriptionId = useId();
  return {
    labelProps: { id: labelId, htmlFor: inputId },
    descriptionProps: { id: descriptionId },
    /** Names and describes the field. */
    fieldProps: {
      'aria-label': hideLabel ? label : undefined,
      'aria-labelledby': hideLabel ? undefined : labelId,
      'aria-describedby': hasDescription ? descriptionId : undefined,
    },
    /** Goes on the input a click on the label focuses. */
    inputProps: { id: inputId },
  };
}
