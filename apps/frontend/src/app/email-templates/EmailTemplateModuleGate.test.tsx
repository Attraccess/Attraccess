import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailTemplateModuleGate } from './EmailTemplateModuleGate';

vi.mock('../../components/licenseRefusal/ModuleLicenseGate', () => ({
  ModuleLicenseGate: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

afterEach(cleanup);

function show(type: string) {
  render(
    <MemoryRouter initialEntries={[`/templates/${type}`]}>
      <Routes>
        <Route path="/templates/:type" element={<EmailTemplateModuleGate>editor</EmailTemplateModuleGate>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('EmailTemplateModuleGate', () => {
  it.each([
    ['sso-access-removed', 'SSO Sign-in Removed'],
    ['plugin.reservations.maintenance-affected', 'Email Templates'],
  ])('heads the page of the missing template %s with a name, not its key', (type, heading) => {
    show(type);
    expect(screen.getByRole('heading')).toHaveTextContent(heading);
  });
});
