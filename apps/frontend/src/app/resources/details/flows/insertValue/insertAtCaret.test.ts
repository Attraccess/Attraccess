import { describe, expect, it } from 'vitest';
import { insertAtCaret } from './insertAtCaret';

describe('insertAtCaret', () => {
  it('inserts at the caret and puts the caret after the insertion', () => {
    expect(insertAtCaret('Hello !', '{{user.name}}', { start: 6, end: 6 })).toEqual({
      value: 'Hello {{user.name}}!',
      caret: 19,
    });
  });

  it('replaces the selected text', () => {
    expect(insertAtCaret('Hello you!', '{{x}}', { start: 9, end: 6 })).toEqual({ value: 'Hello {{x}}!', caret: 11 });
  });

  it('appends when the field never had a caret', () => {
    expect(insertAtCaret('Hi ', '{{x}}', null)).toEqual({ value: 'Hi {{x}}', caret: 8 });
  });

  it('keeps a caret from a longer text within the text', () => {
    expect(insertAtCaret('ab', '{{x}}', { start: 10, end: 12 })).toEqual({ value: 'ab{{x}}', caret: 7 });
  });
});
