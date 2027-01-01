// People, roles, sign-in and email settings. What the demo has no data for (a sign-in provider, a user with two-factor
// sign-in) is answered here instead of by the API: a real provider would show on the sign-in page of every other shot.
const answer = (page, url, json) =>
  page.route(url, (route) => (route.request().method() === 'GET' ? route.fulfill({ json }) : route.fallback()));

const PROVIDERS = [{ id: 1, name: 'Keycloak', type: 'OIDC' }];
const withProvider = async (page) => {
  await answer(page, /\/api\/auth\/sso\/providers(\?.*)?$/, PROVIDERS);
  await page.reload();
};

const CSV = `E-Mail,Login,Vorname / First,Nachname / Last,Rolle / Role
f.holm@example.com,finn.holm,Finn,Holm,
g.lorenz@example.com,greta.lorenz,Greta,Lorenz,resource-manager
h.stein@example.com,hugo.stein,Hugo,Stein,
`;

const button = (page, name) => page.getByRole('button', { name, exact: true });
/** Picks an entry of one of the app's own dropdown fields by the key of the entry. */
async function pick(page, trigger, key) {
  await trigger.click();
  const entry = page.locator(`[data-cy="select-item-${key}"]`).locator('visible=true');
  await entry.click();
  // The list fades out; the next one can have the same entry.
  await entry.waitFor({ state: 'hidden' });
}
/** The email editor draws the message in a frame of its own, some time after the page. */
const editorReady = async (page) => {
  await page.frameLocator('iframe.gjs-frame').locator('body td').first().waitFor();
  await page.waitForFunction(() => {
    const images = [...(document.querySelector('iframe.gjs-frame')?.contentDocument?.images ?? [])];
    return images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0);
  });
  await page.waitForTimeout(1500);
};
const resourcesListed = async (page) => {
  await page.locator('main').getByText('Epilog Fusion Laser').first().waitFor();
  // The state and the picture of each machine follow one by one.
  await page.waitForFunction(() => {
    const shown = [...document.querySelectorAll('main img')].filter(
      (image) => image.getBoundingClientRect().top < innerHeight,
    );
    const states = document.querySelector('main').innerText.match(/Available|Verfügbar|In Use|In Benutzung/gi) ?? [];
    return states.length >= 5 && shown.every((image) => image.complete && image.naturalWidth > 0);
  });
};

/** What the person may use and the roles held arrive after the page itself. */
const userLoaded = async (page) => {
  await page.locator('[data-cy=user-access-count]').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-cy=user-topic-roles]')?.innerText.includes('…'));
};
const userPage = async (page) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await userLoaded(page);
  await page.locator('[data-cy^=user-access-group-] button').first().click();
};
const roleEditor = async (page) => {
  await userLoaded(page);
  await page.locator('[data-cy=user-topic-roles-action]').click();
  await page.locator('[data-cy=user-role-permissions]').waitFor();
};
const disableConfirmation = async (page) => {
  await userLoaded(page);
  await page.locator('[data-cy=user-topic-account]').click();
  await page.locator('[data-cy=admin-disable-user-button]').click();
};

const RECOVERY = {
  totpEnabled: true,
  recoveryCodesRemaining: 0,
  ssoUser: false,
  privileged: false,
  recoveryPending: false,
  activeCode: null,
  pendingRequest: null,
  blockedUntil: null,
  inPersonOnlyUntil: null,
  eligibleApproverCount: 1,
  canDecide: false,
  canIssueApproved: false,
};

const newProvider = '/settings/sso/providers/new';

export default [
  // People
  { name: 'users-list', path: '/users' },
  {
    name: 'users-register',
    path: '/',
    as: null,
    run: (page, { t }) => button(page, t('Konto erstellen', 'Create an account')).click(),
  },
  {
    name: 'users-invite',
    path: '/users',
    clip: '[role=dialog]',
    run: async (page, { t }) => {
      await button(page, t('Benutzer einladen', 'Invite user')).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(t('Benutzername', 'Username')).fill('finn.holm');
      await dialog.getByLabel(t('Vorname', 'First name')).fill('Finn');
      await dialog.getByLabel(t('Nachname', 'Last name')).fill('Holm');
      await dialog.getByLabel(t('E-Mail', 'Email')).fill('f.holm@example.com');
    },
  },
  {
    name: 'users-invite-csv',
    path: '/users',
    viewport: 'wide',
    clip: '[role=dialog]',
    run: async (page, { t }) => {
      await button(page, t('Benutzer einladen', 'Invite user')).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('tab', { name: t('CSV-Import', 'CSV import') }).click();
      const chooser = page.waitForEvent('filechooser');
      await button(dialog, t('Datei auswählen', 'Select file')).click();
      await (await chooser).setFiles({ name: 'members.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
      await pick(page, dialog.getByRole('button', { name: t('E-Mail', 'Email') }).first(), 'E-Mail');
      await pick(page, dialog.getByRole('button', { name: t('Benutzername', 'Username') }).first(), 'Login');
      await pick(page, dialog.getByRole('button', { name: t('Vorname', 'First name') }).first(), 'Vorname / First');
      await pick(page, dialog.getByRole('button', { name: t('Nachname', 'Last name') }).first(), 'Nachname / Last');
      await pick(page, dialog.getByRole('button', { name: t('Rollenspalte', 'Role column') }).first(), 'Rolle / Role');
    },
  },
  { name: 'users-details', path: '/users/3', viewport: 'wide', run: userPage, clip: '[data-cy=user-details-sections]' },
  { name: 'users-assign-roles', path: '/users/3', clip: '[role=dialog]', run: roleEditor },
  { name: 'users-disable', path: '/users/3', clip: '[role=alertdialog]', run: disableConfirmation },
  {
    name: 'users-signup-domains',
    path: '/settings/security',
    run: (page, { t }) => page.getByText(t('Diese Domain hinzufügen', 'Add this domain')).first().waitFor(),
    clip: (page, { t }) =>
      page
        .getByText(t('Erlaubte Registrierungs-Domains', 'Allowed signup domains'), { exact: true })
        .locator('xpath=ancestor::*[.//input][1]'),
  },
  // Roles
  { name: 'roles-list', path: '/settings/roles' },
  {
    name: 'roles-create',
    path: '/settings/roles',
    clip: '[role=dialog]',
    run: async (page, { t }) => {
      await button(page, t('Rolle erstellen', 'Create role')).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Name').fill(t('Werkstattleitung', 'Workshop lead'));
    },
  },
  // Single sign-on
  { name: 'sso-login', path: '/', as: null, run: withProvider },
  { name: 'sso-providers', path: '/settings/sso', run: withProvider },
  {
    name: 'sso-discovery',
    path: newProvider,
    run: (page, { t }) => button(page, t('Auto-Entdeckung', 'Auto-Discovery')).click(),
  },
  {
    name: 'sso-role-mapping',
    path: newProvider,
    clip: '[role=dialog]',
    run: async (page, { t }) => {
      await button(page, t('Zuordnung hinzufügen', 'Add mapping')).click();
      const dialog = page.getByRole('dialog');
      await pick(page, page.locator('[data-cy=sso-provider-form-oidc-role-mapping-role-select]'), 'resource-manager');
      await dialog.getByLabel(t('IdP-Gruppe', 'IdP group')).fill('laser-team');
      await page.waitForTimeout(600);
    },
  },
  // Two-factor sign-in
  {
    name: 'two-factor-recover',
    path: '/users/2',
    // The account drawer is a dialog too: clip to the one with the reason field.
    clip: '[role=dialog]:has(textarea)',
    run: async (page, { t }) => {
      await answer(page, /\/api\/users\/2\/two-factor$/, RECOVERY);
      await page.reload();
      await page.locator('[data-cy=user-topic-two-factor-action]').click();
      await button(page, t('Zwei-Faktor-Anmeldung wiederherstellen', 'Recover two-factor sign-in')).click();
      await page
        .getByRole('dialog')
        .getByLabel(t('Grund', 'Reason'))
        .fill(t('Handy verloren, Ausweis geprüft', 'Lost phone, ID checked'));
    },
  },
  {
    name: 'two-factor-setup',
    path: '/account',
    clip: 'main',
    padding: 0,
    run: async (page, { t }) => {
      await page.setViewportSize({ width: 1280, height: 1150 });
      await page.route(/\/api\/auth\/two-factor\/setup$/, (route) =>
        route.fulfill({
          status: 201,
          json: {
            secret: 'JBSWY3DPEHPK3PXP',
            otpauthUrl: 'otpauth://totp/Attraccess:demo?secret=JBSWY3DPEHPK3PXP&issuer=Attraccess',
          },
        }),
      );
      await page
        .getByText(t('Zwei-Faktor-Authentifizierung', 'Two-factor authentication'), { exact: true })
        .first()
        .click();
      await button(page, t('2FA aktivieren', 'Enable 2FA')).click();
    },
  },
  // Email
  {
    name: 'email-settings',
    path: '/settings/email',
    run: async (page, { t }) => {
      await page.getByLabel('Host').fill('smtp.example.com');
      await page.getByLabel('Port').fill('587');
      await page.getByLabel(t('Benutzername', 'Username')).fill('workshop@example.com');
      await page.getByLabel('Host').blur();
    },
  },
  { name: 'email-templates', path: '/settings/email/templates' },
  {
    name: 'email-template-editor',
    path: '/settings/email/templates/user-invitation',
    viewport: 'wide',
    run: editorReady,
  },
  { name: 'email-layout', path: '/settings/email/layout', viewport: 'wide', run: editorReady },
  // Light and dark
  { name: 'theme-light', path: '/resources', run: resourcesListed },
  {
    name: 'theme-dark',
    path: '/resources',
    run: async (page) => {
      await resourcesListed(page);
      await page.evaluate(() => {
        document.documentElement.classList.remove('light');
        document.documentElement.classList.add('dark');
        document.documentElement.dataset.theme = 'dark';
      });
    },
  },
];
