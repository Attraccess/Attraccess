import '@testing-library/jest-dom/vitest';
import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Route, useNavigate } from 'react-router-dom';
import { expect, it } from 'vitest';
import { TestWrapper } from '../../../../test-utils/wrappers';
import { MissingNodeNoticeProvider } from './MissingNodeNoticeProvider';
import { useMissingNodeNotice } from './useMissingNodeNotice';

const NOTICE = 'The linked node is no longer in this flow.';

/** A view of the flow page that finds the node missing, like the simple view and the canvas it falls back to. */
function View() {
  const tell = useMissingNodeNotice();
  useEffect(() => tell('gone'), [tell]);
  return null;
}

function Page() {
  const navigate = useNavigate();
  return (
    <MissingNodeNoticeProvider>
      <View />
      <View />
      <button onClick={() => navigate('/?node=gone')}>Open the link again</button>
    </MissingNodeNoticeProvider>
  );
}

it('tells once per link, whichever view finds out', async () => {
  render(<TestWrapper initialRoute="/" routes={<Route path="/" element={<Page />} />} />);

  expect(await screen.findByText(NOTICE)).toBeInTheDocument();
  expect(screen.getAllByText(NOTICE)).toHaveLength(1);

  fireEvent.click(screen.getByText('Open the link again'));
  await waitFor(() => expect(screen.getAllByText(NOTICE)).toHaveLength(2));
});
