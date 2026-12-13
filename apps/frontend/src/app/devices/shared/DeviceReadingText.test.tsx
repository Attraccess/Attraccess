import '@testing-library/jest-dom/vitest';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DeviceReadingText } from './DeviceReadingText';

afterEach(cleanup);

it('never shows a missing value as 0 or off', () => {
  const reading = { available: false, value: null, reason: 'timeout', lastKnown: { value: 0, observedAt: null } };
  const { container } = render(
    <DeviceReadingText kind={{ type: 'number', unit: 'W' }} reading={reading as never} isDetailed />,
  );
  expect(container).toHaveTextContent('Not available: There was no answer in time');
  expect(container).toHaveTextContent('last known: 0 W');
});

it('shows choices by name, and on and off in words', () => {
  const options = [{ value: 'eco', name: { en: 'Economy', de: 'Sparen' } }];
  const read = (value: unknown) => ({ available: true, value, reason: null, lastKnown: null }) as never;
  const { container } = render(
    <>
      <DeviceReadingText kind={{ type: 'enum', options }} reading={read('eco')} />
      <DeviceReadingText kind={{ type: 'boolean' }} reading={read(false)} />
    </>,
  );
  expect(container).toHaveTextContent('EconomyOff');
});
