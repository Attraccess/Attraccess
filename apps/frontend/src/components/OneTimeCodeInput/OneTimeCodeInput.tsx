import React, { useId, useLayoutEffect, useMemo, useRef } from 'react';
import { Description, InputOTP, Label, REGEXP_ONLY_DIGITS } from '@heroui/react';

export interface OneTimeCodeInputProps {
  label?: React.ReactNode;
  description?: React.ReactNode;
  /** Controlled value of the code. */
  value?: string;
  onChange?: (value: string) => void;
  /** Number of characters. Defaults to 6. */
  length?: number;
  name?: string;
  id?: string;
  isDisabled?: boolean;
  autoFocus?: boolean;
  /** Regular expression (as a string) the whole code has to match. Defaults to digits only. */
  pattern?: string;
  /** Keyboard hint for touch devices. Defaults to `numeric`; use `text` for codes with letters. */
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  /** Show the slots in groups of this size with a separator between them, e.g. 3 for `XXX-XXX`. */
  groupSize?: number;
  /** Cleans typed text before it is stored, e.g. turns letters to upper case. */
  normalize?: (value: string) => string;
  /** Cleans pasted text before it reaches the slots, e.g. removes spaces and a hyphen. */
  pasteTransformer?: (pasted: string) => string;
  /** The code has no look-alike words to correct: turn off browser spell checking and autofill. */
  isPlainCode?: boolean;
  'data-cy'?: string;
}

/**
 * One-time-code (OTP/2FA) input rendered as individual character slots.
 * Wraps HeroUI's `InputOTP`. It takes digits only unless a `pattern` is given.
 */
export const OneTimeCodeInput: React.FC<OneTimeCodeInputProps> = ({
  label,
  description,
  value,
  onChange,
  length = 6,
  name,
  id,
  isDisabled,
  autoFocus,
  pattern = REGEXP_ONLY_DIGITS,
  inputMode = 'numeric',
  groupSize,
  normalize,
  pasteTransformer,
  isPlainCode,
  'data-cy': dataCy,
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const groups = useMemo(() => {
    const size = groupSize && groupSize > 0 ? groupSize : length;
    const slots = Array.from({ length }, (_, index) => index);
    return Array.from({ length: Math.ceil(length / size) }, (_, group) =>
      slots.slice(group * size, (group + 1) * size),
    );
  }, [length, groupSize]);

  const containerRef = useRef<HTMLDivElement>(null);
  // Where the caret was when `normalize` changed what was typed (a lower-case letter in a middle box).
  const caretToRestore = useRef<[number, number] | null>(null);
  const codeInput = () => containerRef.current?.querySelector('input') ?? null;

  const handleChange =
    onChange &&
    ((next: string) => {
      const normalized = normalize ? normalize(next) : next;
      const input = codeInput();
      if (normalized !== next && input?.selectionStart != null) {
        caretToRestore.current = [input.selectionStart, input.selectionEnd ?? input.selectionStart];
      }
      onChange(normalized);
    });

  // React writes a normalized value back into the input, which puts the caret at the end, so the next character
  // would land in the last box. Put it back where the typing left it; input-otp then selects the next box.
  useLayoutEffect(() => {
    const caret = caretToRestore.current;
    caretToRestore.current = null;
    const input = codeInput();
    if (!caret || !input || document.activeElement !== input) return;
    input.setSelectionRange(caret[0], caret[1]);
    document.dispatchEvent(new Event('selectionchange'));
  }, [value]);

  // Pasted text as long as a whole code replaces what the boxes hold, or is refused when it is not a valid code.
  // input-otp would insert it at the caret instead, so a code pasted over a full field would keep most of the old one.
  // Shorter text is left to input-otp.
  const handlePasteCapture =
    pasteTransformer && onChange
      ? (event: React.ClipboardEvent<HTMLDivElement>) => {
          const pasted = pasteTransformer(event.clipboardData.getData('text/plain'));
          if (pasted.length < length) return;
          event.preventDefault();
          event.stopPropagation();
          if (pasted.length === length && new RegExp(pattern).test(pasted))
            onChange(normalize ? normalize(pasted) : pasted);
        }
      : undefined;

  return (
    <div ref={containerRef} className="flex flex-col gap-1.5" onPasteCapture={handlePasteCapture}>
      {label && (
        <Label htmlFor={inputId} isDisabled={isDisabled}>
          {label}
        </Label>
      )}
      <InputOTP
        id={inputId}
        name={name}
        // Normalize to keep InputOTP consistently controlled (never undefined).
        value={value ?? ''}
        onChange={handleChange}
        maxLength={length}
        pattern={pattern}
        inputMode={inputMode}
        autoComplete={isPlainCode ? 'off' : 'one-time-code'}
        spellCheck={isPlainCode ? false : undefined}
        autoCapitalize={isPlainCode ? 'characters' : undefined}
        pasteTransformer={pasteTransformer}
        isDisabled={isDisabled}
        autoFocus={autoFocus}
        data-cy={dataCy}
      >
        {groups.map((slots, group) => (
          <React.Fragment key={slots[0]}>
            {group > 0 && <InputOTP.Separator />}
            <InputOTP.Group>
              {slots.map((index) => (
                <InputOTP.Slot key={index} index={index} />
              ))}
            </InputOTP.Group>
          </React.Fragment>
        ))}
      </InputOTP>
      {description && <Description>{description}</Description>}
    </div>
  );
};
