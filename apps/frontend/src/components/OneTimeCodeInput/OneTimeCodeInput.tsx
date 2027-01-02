import React, { useId, useMemo, useRef } from 'react';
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
  /**
   * Nobody sees or reaches the field, but a password manager can still fill it. It floats in the gap above its place,
   * which needs the spacing of `space-y-6`. Bitwarden fills a code field only when it is at least 10x10 px, not clipped,
   * not transparent and the topmost element at its centre, so `hidden`, `sr-only` or `opacity-0` would switch it off.
   */
  isConcealed?: boolean;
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
  isConcealed,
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

  // When `normalize` changes what was typed (a lower-case letter in a middle box), the input gets the normalized text
  // here, with the caret where the typing left it. React would otherwise write it back itself and put the caret at the
  // end, so the next character would land in the last box; input-otp then selects the box after the edited one.
  const handleChange =
    onChange &&
    ((next: string) => {
      const normalized = normalize ? normalize(next) : next;
      const input = containerRef.current?.querySelector('input');
      if (normalized !== next && input && input.value === next && input.selectionStart != null) {
        const start = input.selectionStart;
        const end = input.selectionEnd ?? start;
        input.value = normalized;
        input.setSelectionRange(start, end);
        document.dispatchEvent(new Event('selectionchange'));
      }
      onChange(normalized);
    });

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
    <div
      ref={containerRef}
      // The input itself draws nothing (its text and background are transparent), so hiding the label and the boxes
      // is enough. The same input stays when the field is shown, so a fill in progress is not broken. Its size is in px:
      // it must not grow with the text size and cover what stands around it.
      className={isConcealed ? 'absolute -mt-5 size-[16px] overflow-hidden' : 'flex flex-col gap-1.5'}
      aria-hidden={isConcealed || undefined}
      onPasteCapture={handlePasteCapture}
      // A press on the empty spot must not put the cursor in a field nobody sees. A manager focuses it by script.
      onMouseDown={isConcealed ? (event) => event.preventDefault() : undefined}
    >
      {label && (
        <Label htmlFor={inputId} isDisabled={isDisabled} className={isConcealed ? 'hidden' : undefined}>
          {label}
        </Label>
      )}
      <InputOTP
        className={isConcealed ? 'h-full' : undefined}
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
        tabIndex={isConcealed ? -1 : undefined}
        data-cy={dataCy}
      >
        {groups.map((slots, group) => (
          <React.Fragment key={slots[0]}>
            {group > 0 && <InputOTP.Separator />}
            <InputOTP.Group className={isConcealed ? 'invisible' : undefined}>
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
