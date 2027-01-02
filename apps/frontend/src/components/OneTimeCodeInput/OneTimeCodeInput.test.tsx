import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OneTimeCodeInput } from './OneTimeCodeInput';

const slots = () => document.querySelectorAll('[data-slot="input-otp-slot"]');
const groups = () => document.querySelectorAll('[data-slot="input-otp-group"]');

describe('OneTimeCodeInput', () => {
  it('takes six digits in one group by default', () => {
    const onChange = vi.fn();
    render(<OneTimeCodeInput label="Code" value="" onChange={onChange} />);
    expect(slots()).toHaveLength(6);
    expect(groups()).toHaveLength(1);
    const input = screen.getByRole('textbox', { name: 'Code' });
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    fireEvent.change(input, { target: { value: 'A' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '123456' } });
    expect(onChange).toHaveBeenCalledWith('123456');
  });

  // There is no layout here, so this pins the classes. Bitwarden skips a field that is smaller than 10x10 px, clipped,
  // transparent or not displayed, and the boxes and the label have to stay out of sight.
  it('conceals the field without making it unfillable for password managers', () => {
    const { rerender } = render(<OneTimeCodeInput label="Code" value="" onChange={vi.fn()} isConcealed />);
    const input = document.querySelector('input') as HTMLInputElement;
    const box = input.closest('[aria-hidden="true"]') as HTMLElement;
    expect(box).toHaveClass('absolute', '-mt-5', 'size-[16px]', 'overflow-hidden');
    expect(input.closest('[data-input-otp-container]')).toHaveClass('h-full');
    for (let node: HTMLElement | null = input; node && node !== box.parentElement; node = node.parentElement)
      expect(node.className).not.toMatch(/(^|\s)(hidden|sr-only|invisible|opacity-\S+)(\s|$)/);
    expect(groups()[0]).toHaveClass('invisible');
    expect(screen.getByText('Code')).toHaveClass('hidden');

    rerender(<OneTimeCodeInput label="Code" value="1" onChange={vi.fn()} />);
    expect(screen.getByRole('textbox', { name: 'Code' })).toBe(input);
    expect(box).not.toHaveClass('absolute');
    expect(groups()[0]).not.toHaveClass('invisible');
    expect(screen.getByText('Code')).not.toHaveClass('hidden');
  });

  it('splits the slots into groups with a separator and cleans typed and pasted text', () => {
    const onChange = vi.fn();
    render(
      <OneTimeCodeInput
        label="Code"
        value=""
        onChange={onChange}
        groupSize={3}
        pattern="^[A-Za-z]*$"
        inputMode="text"
        normalize={(value) => value.toUpperCase()}
        pasteTransformer={(pasted) => pasted.replace(/[\s-]/g, '').toUpperCase()}
        isPlainCode
      />,
    );
    expect(slots()).toHaveLength(6);
    expect(groups()).toHaveLength(2);
    const input = screen.getByRole('textbox', { name: 'Code' });
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(onChange).toHaveBeenLastCalledWith('ABC');
    fireEvent.paste(input, { clipboardData: { getData: () => ' abc-def ' } });
    expect(onChange).toHaveBeenLastCalledWith('ABCDEF');
  });

  it('keeps the caret in place when a letter typed into a middle box is turned to upper case', () => {
    function Controlled() {
      const [value, setValue] = React.useState('ABCDEF');
      return (
        <OneTimeCodeInput
          label="Code"
          value={value}
          onChange={setValue}
          pattern="^[A-Za-z]*$"
          inputMode="text"
          normalize={(next) => next.toUpperCase()}
        />
      );
    }
    render(<Controlled />);
    const input = screen.getByRole('textbox', { name: 'Code' }) as HTMLInputElement;
    input.focus();
    // A click on the third box selects it.
    input.setSelectionRange(2, 3);
    document.dispatchEvent(new Event('selectionchange'));
    // What the browser does when "x" replaces the third box: the text changes and the caret stays after it.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'ABxDEF');
    input.setSelectionRange(3, 3);
    fireEvent.input(input);
    expect(input).toHaveValue('ABXDEF');
    // The fourth box is next, not the last one.
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 4]);
    // Retyping the first box in lower case leaves the code as it was: the second box is next all the same.
    input.setSelectionRange(0, 1);
    document.dispatchEvent(new Event('selectionchange'));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'aBXDEF');
    input.setSelectionRange(1, 1);
    fireEvent.input(input);
    expect(input).toHaveValue('ABXDEF');
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 2]);
  });

  it('replaces the whole code with a pasted one and refuses a pasted code that is not valid', () => {
    const onChange = vi.fn();
    render(
      <OneTimeCodeInput
        label="Code"
        value="ABCDEF"
        onChange={onChange}
        pattern="^[A-Z]*$"
        inputMode="text"
        pasteTransformer={(pasted) => pasted.replace(/[\s-]/g, '').toUpperCase()}
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Code' });
    fireEvent.paste(input, { clipboardData: { getData: () => 'ghi-jkl' } });
    expect(onChange).toHaveBeenLastCalledWith('GHIJKL');
    onChange.mockClear();
    fireEvent.paste(input, { clipboardData: { getData: () => 'GHI-JK1' } });
    expect(onChange).not.toHaveBeenCalled();
  });
});
