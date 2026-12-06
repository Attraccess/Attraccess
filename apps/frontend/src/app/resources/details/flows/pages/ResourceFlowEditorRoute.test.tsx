import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route } from 'react-router-dom';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ResourceFlowEditorRoute } from './ResourceFlowEditorRoute';
import { TestWrapper } from '../../../../../test-utils/wrappers';

// Stands for any state of the page, such as an open dialog or a pending switch.
vi.mock('./ResourceFlowEditorPage', () => ({
  ResourceFlowEditorPage: function Page() {
    const [dialogOpen, setDialogOpen] = useState(false);
    return (
      <>
        <button onClick={() => setDialogOpen(true)}>Edit details</button>
        {dialogOpen && <div role="dialog">details</div>}
        <Link to="/resources/5/flows/4">other flow</Link>
      </>
    );
  },
}));

describe('ResourceFlowEditorRoute', () => {
  it('starts the page afresh for another flow', async () => {
    const user = userEvent.setup();
    render(
      <TestWrapper
        initialRoute="/resources/5/flows/3"
        routes={<Route path="/resources/:id/flows/:flowId" element={<ResourceFlowEditorRoute />} />}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit details' }));

    await user.click(screen.getByRole('link', { name: 'other flow' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
