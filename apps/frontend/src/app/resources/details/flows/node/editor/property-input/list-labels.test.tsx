import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { get } from 'lodash-es';
import { afterEach, expect, it, vi } from 'vitest';
import { PropertyInput, type Property } from './index';
import { SettingsReadOnlyContext } from './settingsReadOnlyContext';
import en from '../../en.json';
import de from '../../de.json';

vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
}));
afterEach(cleanup);

const LISTS = [
  ['processing.set-payload', 'entries', ['key', 'value']],
  ['processing.variables.set', 'variables', ['key', 'value', 'scope']],
  ['processing.variables.get', 'variables', ['key', 'scope', 'payloadPath']],
  ['input.variable.changed', 'watches', ['key', 'scope']],
] as const;

const cases = LISTS.flatMap(([nodeType, name, fields]) =>
  Object.entries({ en, de }).flatMap(([language, texts]) =>
    [false, true].map((readOnly) => ({ nodeType, name, fields, language, texts, readOnly })),
  ),
);

it.each(cases)(
  'labels every field of an entry of $nodeType ($language, view only: $readOnly)',
  ({ nodeType, name, fields, texts, readOnly }) => {
    const exists = (key: string) => typeof get(texts, key) === 'string';
    const properties = Object.fromEntries(fields.map((field) => [field, { type: 'string' } as Property<unknown>]));
    render(
      <SettingsReadOnlyContext.Provider value={readOnly}>
        <PropertyInput
          nodeType={nodeType}
          name={name}
          schema={{ type: 'array', items: { type: 'object', properties, required: ['key'] } } as Property<unknown>}
          value={[Object.fromEntries(fields.map((field) => [field, 'x']))]}
          onChange={vi.fn()}
          tNodeTranslations={(key) => String(get(texts, key) ?? `!!! ${key}`)}
          tNodeExists={exists}
          isRequired={false}
        />
      </SettingsReadOnlyContext.Provider>,
    );
    for (const field of fields) {
      const label = String(get(texts, `nodes.${nodeType}.config.${name}.items.${field}.label`));
      const input = screen.getByRole<HTMLInputElement>('textbox', { name: (name) => name.includes(label) });
      expect(input.required).toBe(field === 'key');
      expect(screen.getByText(label).tagName).toBe('LABEL');
    }
    expect(screen.queryByText(/!!!/)).not.toBeInTheDocument();
  },
);
