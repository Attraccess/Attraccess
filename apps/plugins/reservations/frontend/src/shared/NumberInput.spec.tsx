import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '@heroui/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumberInput } from './NumberInput';

vi.setConfig({ testTimeout: 30_000 });

afterEach(cleanup);

function Controlled({ initial, onValue }: Readonly<{ initial: number; onValue: (value: number) => void }>) {
  const [value, setValue] = useState(initial);
  return (
    <NumberInput
      label="Minutes"
      value={value}
      max={100_000}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}

describe('NumberInput', () => {
  // Digit grouping would show "1,440" and turn typed 10080 into "1,0080" mid-typing, which is no whole number.
  it.each(['en-US', 'de-DE'])('reports a typed five-digit number while typing (%s)', async (locale) => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(
      <I18nProvider locale={locale}>
        <Controlled initial={1440} onValue={onValue} />
      </I18nProvider>,
    );
    const field = screen.getByRole('textbox', { name: 'Minutes' });
    expect(field).toHaveValue('1440');
    await user.clear(field);
    await user.type(field, '10080');
    expect(field).toHaveFocus();
    expect(field).toHaveValue('10080');
    expect(onValue).toHaveBeenLastCalledWith(10080);
  });

  it('reports a digit added to a four-digit value', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(
      <I18nProvider locale="de-DE">
        <Controlled initial={1440} onValue={onValue} />
      </I18nProvider>,
    );
    const field = screen.getByRole('textbox', { name: 'Minutes' });
    await user.type(field, '0');
    expect(field).toHaveValue('14400');
    expect(onValue).toHaveBeenLastCalledWith(14400);
  });
});
