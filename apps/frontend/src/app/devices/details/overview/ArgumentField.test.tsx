import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DeviceArgumentDto } from '@attraccess/react-query-client';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { ArgumentField, type ArgumentValue } from './ArgumentField';

const text = (en: string) => ({ en, de: en });
// `type` is an enum of the generated client: the plain values are what the API sends.
const argument = (patch: Record<string, unknown>): DeviceArgumentDto =>
  ({ key: 'arg', name: text('Level'), type: 'string', ...patch }) as unknown as DeviceArgumentDto;

/** The field with the value it reports, as an action row keeps it. */
function Harness({ of, initial }: Readonly<{ of: DeviceArgumentDto; initial?: ArgumentValue }>) {
  const [value, setValue] = useState<ArgumentValue | undefined>(initial);
  return (
    <>
      <ArgumentField argument={of} value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value) ?? 'undefined'}</output>
    </>
  );
}
const value = () => screen.getByTestId('value').textContent;
afterEach(cleanup);

it('offers the options of a choice by name and reports the chosen value', async () => {
  const options = [
    { value: 'slow', name: text('Slow') },
    { value: 'fast', name: text('Fast') },
  ];
  render(<Harness of={argument({ type: 'choice', name: text('Speed'), options, description: text('How fast') })} />);
  expect(screen.getByText('How fast')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Speed/ }));
  await userEvent.click(await screen.findByRole('option', { name: 'Fast' }));
  expect(value()).toBe('"fast"');
});

it('takes text, and an emptied field is no value', async () => {
  render(<Harness of={argument({ name: text('Message'), description: text('Shown on the display') })} />);
  const field = screen.getByRole('textbox', { name: 'Message' });
  await userEvent.type(field, 'Hi');
  expect(value()).toBe('"Hi"');
  await userEvent.clear(field);
  expect(value()).toBe('undefined');
  expect(screen.getByText('Shown on the display')).toBeInTheDocument();
});

it('takes several lines when the argument is multiline', () => {
  render(<Harness of={argument({ name: text('Script'), multiline: true })} />);
  expect(screen.getByRole('textbox', { name: 'Script' }).tagName).toBe('TEXTAREA');
});

it('takes a number within its limits, starting at its default, with the unit in the label', async () => {
  render(
    <Harness
      of={argument({ type: 'number', min: 0, max: 100, step: 5, unit: '%', description: text('Brightness') })}
      initial={40}
    />,
  );
  const field = screen.getByRole('spinbutton', { name: 'Level (%)' });
  expect(field).toHaveValue(40);
  expect(field).toHaveAttribute('min', '0');
  expect(field).toHaveAttribute('max', '100');
  expect(field).toHaveAttribute('step', '5');
  await userEvent.clear(field);
  expect(value()).toBe('undefined');
  await userEvent.type(field, '75');
  expect(value()).toBe('75');
  expect(screen.getByText('Brightness')).toBeInTheDocument();
});

it('takes a duration as a number of its unit', async () => {
  render(<Harness of={argument({ type: 'duration', name: text('For'), unit: 's' })} />);
  await userEvent.type(screen.getByRole('spinbutton', { name: 'For (s)' }), '3');
  expect(value()).toBe('3');
});

it('shows a slider for a number that asks for one, at its minimum until it is moved', () => {
  render(
    <Harness of={argument({ type: 'number', control: 'slider', min: 10, max: 20, description: text('Dim it') })} />,
  );
  const slider = screen.getByRole('slider');
  expect(screen.getByRole('group', { name: 'Level' })).toBeInTheDocument();
  expect(slider).toHaveValue('10');
  fireEvent.change(slider, { target: { value: '15' } });
  expect(value()).toBe('15');
  expect(screen.getByText('Dim it')).toBeInTheDocument();
});

it('picks a colour, white until one is chosen', () => {
  render(<Harness of={argument({ type: 'color', name: text('Colour'), description: text('Of the light') })} />);
  const field = screen.getByLabelText('Colour');
  expect(field).toHaveValue('#ffffff');
  fireEvent.change(field, { target: { value: '#ff0000' } });
  expect(value()).toBe('"#ff0000"');
  expect(screen.getByText('Of the light')).toBeInTheDocument();
});

it('switches a yes-or-no argument on and off', async () => {
  render(<Harness of={argument({ type: 'boolean', name: text('On') })} initial={false} />);
  const toggle = screen.getByRole('switch', { name: 'On' });
  expect(toggle).not.toBeChecked();
  await userEvent.click(toggle);
  expect(value()).toBe('true');
});
