import { describe, expect, it } from 'vitest';
import { documentationHeadline } from './documentationHeadline';

describe('documentationHeadline', () => {
  it('counts the first numbered list only, nested lines included', () => {
    const markdown = '## Before\n\n1. one\n   detail\n2) two\n\nText\n\n1. another list\n';

    expect(documentationHeadline(markdown)).toEqual({ steps: 2, heading: 'Before' });
  });

  it('finds neither in plain text', () => {
    expect(documentationHeadline('Just text.')).toEqual({ steps: 0, heading: undefined });
  });
});
