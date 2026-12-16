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
});
