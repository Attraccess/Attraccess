// The setup wizard. Take these on an empty instance, before seed.mjs creates the first user.
const open =
  (de, en) =>
  (page, { t }) =>
    page.getByRole('button', { name: t(de, en), exact: true }).click();
const wizard = (page, { t }) =>
  page
    .getByRole('heading', { name: t('Ersteinrichtung', 'First-time setup') })
    .locator('xpath=ancestor::*[contains(@class,"max-w-3xl")]');

export default [
  { name: 'setup-wizard-start', path: '/first-time-setup', as: null },
  {
    name: 'setup-wizard-email',
    path: '/first-time-setup',
    as: null,
    run: open('E-Mail (SMTP)', 'Email (SMTP)'),
    clip: wizard,
  },
  { name: 'setup-wizard-license', path: '/first-time-setup', as: null, run: open('Lizenz', 'License'), clip: wizard },
  {
    name: 'setup-wizard-admin',
    path: '/first-time-setup',
    as: null,
    run: open('Admin-Benutzer anlegen', 'Create admin user'),
    clip: wizard,
  },
];
