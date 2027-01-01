// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { slicerNozzle, stubLayout } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { AllSettings } from './AllSettings';

afterEach(cleanup);

it('shows the chosen group again after a search, and scrolls nothing when it opens', async () => {
  stubLayout();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  mount(
    <StrictMode>
      <AllSettings
        settings={{ limits: slicerNozzle.limits, defaults: {} }}
        advanced={{}}
        onChange={vi.fn()}
        onReset={vi.fn()}
      />
    </StrictMode>,
  );
  await frame();
  await frame();
  expect(scroll).not.toHaveBeenCalled();
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'wall' } });
  expect(screen.queryByRole('tab')).toBeNull();
  fireEvent.change(search, { target: { value: '' } });
  await waitFor(() => expect(scroll).toHaveBeenCalled());
});
