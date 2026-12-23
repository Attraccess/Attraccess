// Resources, projects and forms, as the people who manage them see them.
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = '[role=dialog]';
/** Only the upper part of the window, for pages that are empty below. */
const top = (height) => ({ clip: 'body', padding: 0, maxHeight: height });

/** Waits until lists, pictures and cards are there: for two seconds, nothing on the page is loading. */
const loaded = async (page) => {
  const busy = '.skeleton, .spinner, [data-slot^="spinner"], [aria-busy="true"]';
  const calm = (selector) =>
    ![...document.querySelectorAll(selector)].some((part) => part.getClientRects().length) &&
    [...document.images].every((image) => image.complete);
  const end = Date.now() + 120000;
  for (let quiet = 0; quiet < 8;) {
    if (Date.now() > end) throw new Error('The page is still loading');
    await page.waitForTimeout(250);
    quiet = (await page.evaluate(calm, busy)) ? quiet + 1 : 0;
  }
};

/** Opens one entry of the settings page and shows only its panel. */
const setting = (id, name, title, run) => ({
  name,
  path: `/resources/${id}/settings`,
  run: async (page, tools) => {
    const row = page.getByRole('button', { name: title(tools) }).first();
    await row.click();
    if (run) await run(page, tools);
  },
  clip: (page) =>
    page
      .locator('section li, section div')
      .filter({ has: page.locator('[id$="-panel"]:visible') })
      .last(),
});

const choose = async (page, scope, label, entry) => {
  await scope.getByRole('button', { name: label }).first().click();
  await page.getByRole('option', { name: entry }).first().click();
};

/** Shows a running mass introduction without starting one: the answer of the server is made up. */
const runningMassIntroduction = async (page, { t }) => {
  const now = Date.now();
  const joined = (userId, firstName, lastName, method, alreadyIntroduced) => ({
    userId,
    username: `${firstName}.${lastName}`.toLowerCase(),
    firstName,
    lastName,
    displayName: `${firstName} ${lastName}`,
    method,
    alreadyIntroduced,
    joinedAt: new Date(now).toISOString(),
  });
  const session = {
    id: 'example',
    publicId: 'example',
    code: '482915',
    codeRefreshAt: new Date(now + 12_000).toISOString(),
    target: { type: 'resource', id: 4, name: 'Shapeoko CNC' },
    reader: null,
    participants: [joined(2, 'Ben', 'Schulz', 'qr', true), joined(5, 'Elif', 'Aydin', 'qr', false)],
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 14 * 60_000).toISOString(),
  };
  await page.route(/\/api\/mass-introductions(\/example)?$/, (route) => route.fulfill({ json: session }));
  await button(page, t('Einweisung gewähren', 'Grant introduction')).click();
  await page.getByRole('tab', { name: t('Sammeleinweisung', 'Mass introduction') }).click();
  await button(page, t('Starten', 'Start')).click();
  await page.getByText('Elif Aydin').first().waitFor();
};

const shots = [
  // Resources
  { name: 'resources-overview', path: '/resources' },
  {
    name: 'resources-create',
    path: '/resources',
    run: async (page, { t }) => {
      await button(page, t('Ressource erstellen', 'Create resource')).first().click();
      await page.getByRole('dialog').getByRole('textbox').first().fill('Laser 2');
    },
    clip: dialog,
    maxHeight: 520,
  },
  { name: 'resources-detail', path: '/resources/1', viewport: 'wide' },
  { name: 'resources-door', path: '/resources/7', ...top(520) },
  { name: 'resources-settings', path: '/resources/1/settings' },
  setting(1, 'resources-behavior-machine', ({ t }) => t('Ressourcentyp und Verhalten', 'Resource type and behavior')),
  setting(4, 'resources-supervision', ({ t }) => t('Beaufsichtigung', 'Supervision')),
  setting(
    1,
    'resources-retraining',
    ({ t }) => t('Nachschulung', 'Retraining'),
    async (page) => {
      const fields = page.locator('[id$="-panel"]:visible').getByRole('spinbutton');
      await fields.nth(0).fill('365');
      await fields.nth(1).fill('90');
      await fields.nth(1).blur();
    },
  ),
  { name: 'resources-groups', path: '/resources/4/groups', ...top(380) },
  {
    name: 'resources-group-page',
    path: '/resource-groups/2',
    viewport: 'wide',
    run: (page) => page.getByRole('row').nth(1).waitFor(),
  },
  { name: 'resources-documentation', path: '/resources/1/documentation/edit' },
  {
    name: 'resources-history',
    path: '/resources/1/history',
    run: async (page, { t }) => {
      await choose(page, page.locator('main'), t('Sitzungen', 'Sessions of'), t('Alle Benutzer', 'All users'));
      await page.getByRole('row').nth(3).waitFor();
    },
  },
  {
    name: 'resources-qr-code',
    path: '/resources/1',
    run: async (page, { t }) => {
      await button(page, t('Weitere Aktionen', 'More actions')).last().click();
      await page.getByRole('menuitem', { name: t('QR-Code', 'QR Code') }).click();
      // The address of the example, not of the machine that takes the pictures.
      const link = page.getByRole('dialog').getByRole('link').first();
      await link.evaluate((element) => {
        element.textContent = element.textContent.replace(/^https?:\/\/[^/]+/, 'https://attraccess.example.org');
      });
    },
    clip: dialog,
  },
  { name: 'resources-kiosk', path: '/kiosk/resources/1?autoLogoff=60', as: 'member' },
  { name: 'resources-3d-models', path: '/printables' },

  // Access
  { name: 'resources-introduction-needed', path: '/resources/1', as: 'newcomer' },
  { name: 'resources-people', path: '/resources/4/people' },
  { name: 'resources-mass-introduction', path: '/resources/4/people', run: runningMassIntroduction, clip: dialog },

  // Sessions
  {
    name: 'resources-machine-ok',
    path: '/resources/2',
    as: 'colleague',
    run: (page, { t }) => button(page, t('Sitzung beenden', 'End Session')).first().click(),
    clip: dialog,
  },
  {
    name: 'resources-change-project',
    path: '/resources/2',
    as: 'colleague',
    run: async (page, { t }) => {
      await button(page, t('Projekt wechseln', 'Change project')).first().click();
      // The box opens the list; the button with the arrow inside it has no size of its own.
      await page.getByRole('dialog').locator('[data-slot="autocomplete-trigger"]').click();
      await page.getByRole('option', { name: 'Robotik AG' }).click();
    },
    clip: dialog,
  },

  // Maintenance
  { name: 'resources-maintenance', path: '/resources/1/maintenance' },
  {
    name: 'resources-maintenance-schedule',
    path: '/resources/1/maintenance',
    run: async (page, { t }) => {
      await button(page, t('Neuer Zeitplan', 'New schedule')).first().click();
      await page.getByRole('dialog').getByRole('textbox').first().fill(t('Linse reinigen', 'Clean the lens'));
    },
    clip: dialog,
  },
  {
    name: 'resources-instant-maintenance',
    path: '/resources/1',
    run: async (page, { t }) => {
      await button(page, t('Sofort-Wartung', 'Instant maintenance')).first().click();
      await page.getByRole('dialog').getByRole('textbox').first().fill(t('Spiegel verschmutzt', 'Dirty mirror'));
    },
    clip: dialog,
  },
  {
    name: 'resources-report-problem',
    path: '/resources/1',
    as: 'member',
    run: async (page, { t }) => {
      await button(page, t('Problem melden', 'Report a problem')).first().click();
      await page
        .getByRole('dialog')
        .getByRole('textbox')
        .first()
        .fill(t('Die Absaugung ist sehr laut.', 'The extraction is very loud.'));
    },
    clip: dialog,
  },

  // CSV export
  { name: 'resources-csv-export', path: '/csv-export' },
  { name: 'resources-csv-columns', path: '/csv-export/resource-usage-hours' },

  // Projects
  { name: 'projects-list', path: '/projects', as: 'member', ...top(420) },
  {
    name: 'projects-create',
    path: '/projects',
    as: 'member',
    run: async (page, { t }) => {
      await button(page, t('Projekt erstellen', 'Create Project')).first().click();
      await page.getByRole('dialog').getByRole('textbox').first().fill(t('Lastenrad', 'Cargo bike'));
    },
    clip: dialog,
  },
  { name: 'projects-details', path: '/projects/1', as: 'member' },
  { name: 'projects-team', path: '/projects/1/team', as: 'member' },
  {
    name: 'projects-invite',
    path: '/projects/2/team',
    as: 'member',
    run: (page, { t }) => button(page, t('Mitglied einladen', 'Invite member')).first().click(),
    clip: dialog,
  },
  { name: 'projects-invitation', path: '/projects', as: 'newcomer' },

  // Forms
  { name: 'forms-list', path: '/forms', ...top(420) },
  { name: 'forms-editor', path: '/forms/1', viewport: 'wide' },
  {
    name: 'forms-fill-in',
    path: '/resources/1',
    as: 'member',
    run: (page, { t }) => button(page, t('Ressource verwenden', 'Start Using Resource')).first().click(),
    clip: dialog,
  },
  { name: 'forms-resource', path: '/resources/1/forms', viewport: 'wide', ...top(420) },
];

export default shots.map((shot) => ({
  ...shot,
  run: async (page, tools) => {
    await loaded(page);
    await shot.run?.(page, tools);
    await loaded(page);
  },
}));
