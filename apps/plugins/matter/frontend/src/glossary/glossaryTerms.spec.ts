import { describe, expect, it } from 'vitest';
import de from '../de.json';
import en from '../en.json';
import { GLOSSARY_TERMS } from './glossaryTerms';

describe('glossary', () => {
  it.each([
    ['en', en],
    ['de', de],
  ])('has a name, a question, a short and a longer explanation for every term in %s', (_, texts) => {
    const glossary = texts.glossary as Record<string, Record<string, string>>;
    expect(Object.keys(glossary).sort()).toEqual([...GLOSSARY_TERMS].sort());
    for (const term of GLOSSARY_TERMS) {
      for (const field of ['name', 'question', 'short', 'more']) expect(glossary[term][field]).toMatch(/\S/);
    }
  });
});
