// @vitest-environment jsdom
// Number fields of the editor: what they show, take and refuse.
import { useState } from 'react';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { limitsOf, NO_LIMITS, SLICE_OPTIONS, type SliceOption } from '../../../shared/slicer/options';
import { mount } from '../test-utils';
import { NumberInput } from './NumberInput';
import { OptionInput } from './OptionInput';

afterEach(cleanup);

const field = () => screen.getByRole('textbox') as HTMLInputElement;
const enter = (value: string) => {
  fireEvent.change(field(), { target: { value } });
  fireEvent.blur(field());
};

function Option({ name, onChange }: { name: string; onChange: (value: unknown) => void }) {
  const [value, setValue] = useState<string | number | undefined>();
  const option = SLICE_OPTIONS.find((item) => item.key === name);
  if (!option) throw new Error(`No option ${name}`);
  const change = (next: string | number | undefined) => {
    setValue(next);
    onChange(next);
  };
  return <OptionInput option={option} profileValue="2" value={value} onChange={change} />;
}

it('shows a small number as it is and stores nothing that was not typed', () => {
  const commit = vi.fn();
  mount(<NumberInput label="Width" value={0.0254} onCommit={commit} />);
  expect(field().value).toBe('0.0254');
  fireEvent.blur(field());
  expect(commit).not.toHaveBeenCalled();
  enter('0,125');
  expect(commit).toHaveBeenCalledWith(0.125);
});

it('asks for the number pad only where no minus is needed', () => {
  mount(<NumberInput label="Width" value={1} onCommit={vi.fn()} />);
  expect(field().inputMode).toBe('decimal');
  cleanup();
  mount(<NumberInput label="X" value={1} signed onCommit={vi.fn()} />);
  expect(field().inputMode).not.toBe('decimal');
});

it('says that only whole numbers are taken, and forgets it with the next one', () => {
  const change = vi.fn();
  mount(<Option name="wall_loops" onChange={change} />);
  enter('2.5');
  expect(screen.getByText(/whole numbers from 1 to 20/)).toBeTruthy();
  expect(field().value).toBe('2.5');
  expect(change).not.toHaveBeenCalled();
  enter('3');
  expect(change).toHaveBeenLastCalledWith(3);
  expect(screen.queryByText(/whole numbers/)).toBeNull();
});

it('leaves the focus in the field whose change was taken back', () => {
  const change = vi.fn();
  mount(<Option name="wall_loops" onChange={change} />);
  enter('3');
  fireEvent.click(screen.getByRole('button', { name: /^Reset/ }));
  expect(change).toHaveBeenLastCalledWith(undefined);
  expect(field().value).toBe('2');
  expect(document.activeElement).toBe(field());
});

it('forgets the refused number when the change is taken back', () => {
  mount(<Option name="wall_loops" onChange={vi.fn()} />);
  enter('3');
  enter('99');
  expect(screen.getByText(/from 1 to 20/)).toBeTruthy();
  const reset = screen.getByRole('button', { name: /^Reset/ });
  // As a press does it: the field loses the focus, then the button acts.
  fireEvent.blur(field());
  fireEvent.click(reset);
  expect(field().value).toBe('2');
  expect(screen.queryByText(/from 1 to 20/)).toBeNull();
});

it('shows no default outside the range the printer has', () => {
  const travel = SLICE_OPTIONS.find((item) => item.key === 'travel_speed') as SliceOption;
  mount(
    <OptionInput
      option={limitsOf(travel, { ...NO_LIMITS, maxSpeed: 500 })}
      profileValue="700"
      value={undefined}
      onChange={vi.fn()}
    />,
  );
  expect(field().value).toBe('500');
});

it('names the unit with the setting, before the note that it was changed', () => {
  const option = SLICE_OPTIONS.find((item) => item.key === 'nozzle_temperature');
  if (!option) throw new Error('No nozzle temperature');
  mount(<OptionInput option={option} profileValue="220" value={230} onChange={vi.fn()} />);
  expect(screen.getByRole('textbox', { name: /^Nozzle temperature \(°C\)\s*Changed\s*\d+–\d+$/ })).toBeTruthy();
});
