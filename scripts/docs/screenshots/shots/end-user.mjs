// What members see, mostly on a phone. States the shared demo can't keep (a running session, notifications in the
// language of the picture, a sign-in that asks for a code) are answered here instead of by the API.
const MINUTE = 60_000;
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** The page is complete once all of these and its pictures are on it. */
const until =
  (...texts) =>
  async (page, { t }) => {
    for (const [de, en = de] of texts) await page.getByText(t(de, en)).first().waitFor();
    await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
  };

const answer = (page, url, json) =>
  page.route(url, (route) => (route.request().method() === 'GET' ? route.fulfill({ json }) : route.fallback()));
/** Changes the API's answer instead of replacing it. */
const adjust = (page, url, change) =>
  page.route(url, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: change(await response.json()) });
  });

const LASER = /\/api\/resources\/1(\?.*)?$/;
const LASER_SESSION = /\/api\/resources\/1\/usage\/active(\?.*)?$/;
const laserPage = '/resources/1';

/** Ben has been at the laser for 35 minutes, planned two hours and may use four. */
const runningSession = async (page, { t }) => {
  const start = Date.now() - 35 * MINUTE;
  const iso = (minutes) => new Date(start + minutes * MINUTE).toISOString();
  const me = await (await page.request.get('/api/users/me')).json();
  const resource = await (await page.request.get('/api/resources/1')).json();
  const projects = await (await page.request.get('/api/projects')).json();
  const project = (projects.data ?? projects).find(({ name }) => name === 'Robotik AG');
  const usage = {
    id: 9001,
    usageAction: 'usage',
    resourceId: 1,
    userId: me.id,
    user: me,
    resource,
    startTime: iso(0),
    startNotes: '',
    endTime: null,
    endNotes: null,
    usageInMinutes: -1,
    projectId: project?.id ?? null,
    project: project ?? null,
    previousUsageId: null,
    projectSwitchCharging: null,
    sessionStartTime: null,
    isFinalized: true,
    lifecyclePending: false,
    supervisorUserId: null,
    supervisorUser: null,
    sessionDurationCreditsPerMinute: 10,
    operatingDurationCreditsPerMinute: 0,
    creditsPerUsage: 100,
    meterRates: [],
    attributedOperatingDurationInMinutes: null,
    billingFactor: 100,
    autoEndAt: iso(120),
    maxAutoEndAt: iso(240),
    estimatedDurationMinutes: 120,
  };
  await answer(page, LASER_SESSION, {
    usage,
    usages: [usage],
    activeSessionCount: 1,
    maxParallelSessions: 1,
    isFull: true,
  });
  await page.reload();
  await until(['Sitzung beenden', 'End Session'], ['Robotik AG'])(page, { t });
};

const notification = (id, category, title, body, minutesAgo, readAt = null) => {
  const createdAt = new Date(Date.now() - minutesAgo * MINUTE).toISOString();
  return {
    id,
    category,
    title,
    body,
    url: '/',
    severity: 'info',
    createdAt,
    updatedAt: createdAt,
    readAt,
    alertKey: null,
    resolvedAt: null,
    alert: null,
  };
};

const openNotifications = async (page, { t }) => {
  const data = [
    notification(1, 'messages', 'Clara Vogt', '240 °C / 80 °C 👍', 4),
    notification(
      2,
      'access_changes',
      t('Neue Einweisung: Epilog Fusion Laser', 'New introduction: Epilog Fusion Laser'),
      t('Clara Vogt hat Sie eingewiesen.', 'Clara Vogt introduced you.'),
      55,
    ),
    notification(
      3,
      'resource_session_ending_soon',
      t('Ihre Sitzung an Prusa MK4 #1 endet bald', 'Your session at Prusa MK4 #1 ends soon'),
      t('Sie endet in 15 Minuten automatisch.', 'It stops automatically in 15 minutes.'),
      60 * 26,
      new Date().toISOString(),
    ),
  ];
  await answer(page, /\/api\/notifications\/centre\?.*$/, { data, total: 3, page: 1, limit: 20, nextPage: null });
  await page.reload();
  await page.getByRole('button', { name: t(/^Benachrichtigungen/, /^Notifications/) }).click();
  await page.getByText('240 °C / 80 °C 👍').waitFor();
};

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const onIphone = async (page) => {
  await page.addInitScript((userAgent) => {
    Object.defineProperty(navigator, 'userAgent', { get: () => userAgent });
    localStorage.removeItem('pwa-install-banner-dismissed-at');
  }, IPHONE);
  return '/dashboard';
};

const member = { as: 'member', viewport: 'mobile' };
const newcomer = { as: 'newcomer', viewport: 'mobile' };

export default [
  // Signing in
  {
    name: 'end-user-login',
    as: null,
    viewport: 'mobile',
    path: async (page) => {
      await answer(page, /\/api\/auth\/sso\/providers(\?.*)?$/, [{ id: 1, name: 'Campus', type: 'OIDC' }]);
      return '/';
    },
  },
  {
    name: 'end-user-login-code',
    as: null,
    viewport: 'mobile',
    path: '/',
    run: async (page, { t }) => {
      await page.route(/\/api\/auth\/session\/local$/, (route) =>
        route.fulfill({ status: 401, json: { statusCode: 401, message: 'TwoFactorRequired' } }),
      );
      await page.locator('#username').fill('ben.schulz');
      await page.locator('#password').fill('correct-Horse-battery-42');
      await button(page, t('Anmelden', 'Sign in')).click();
      await page.getByText(t('Geben Sie den sechsstelligen Code', 'Enter the six-digit code')).waitFor();
    },
    clip: '[data-cy="login-form"]',
  },
  // Dashboard
  {
    name: 'end-user-dashboard',
    as: 'member',
    path: '/dashboard',
    run: until(['Clara Vogt'], [/^24[.,]9/], ['Festool Kapex KS 120']),
  },
  {
    name: 'end-user-dashboard-gallery',
    as: 'member',
    path: '/dashboard',
    run: async (page, { t }) => {
      await button(page, t('Dashboard bearbeiten', 'Edit dashboard')).click();
      await button(page, t('Widget hinzufügen', 'Add widget')).click();
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  // Machines
  {
    name: 'end-user-resources',
    ...member,
    path: '/resources',
    run: until(['Prusa MK4 #2'], ['In Benutzung', 'In Use']),
  },
  {
    name: 'end-user-resources-filter',
    ...member,
    path: '/resources',
    run: (page, { t }) => button(page, t('Ressourcen filtern', 'Filter resources')).click(),
    clip: '[role=dialog]',
    padding: 0,
  },
  {
    name: 'end-user-introduction-needed',
    ...newcomer,
    path: laserPage,
    run: until(['Clara Vogt fragen', 'Ask Clara Vogt'], ['Problem melden', 'Report a problem']),
    clip: 'body',
    padding: 0,
    maxHeight: 580,
  },
  {
    name: 'end-user-introduction-ask',
    ...newcomer,
    path: laserPage,
    run: async (page, { t }) => {
      await button(page, t('Clara Vogt fragen', 'Ask Clara Vogt')).click();
      await page.waitForURL(/messages/);
      // The whole draft is readable, not just its first two lines.
      await page.locator('textarea').evaluate((field) => field.style.setProperty('height', '7.5rem'));
    },
  },
  {
    name: 'end-user-session-start',
    ...member,
    path: laserPage,
    run: until(['Ressource verwenden', 'Start Using Resource'], ['Problem melden', 'Report a problem']),
    clip: 'body',
    padding: 0,
    maxHeight: 480,
  },
  {
    name: 'end-user-session-duration',
    ...member,
    path: async (page) => {
      await adjust(page, LASER, (resource) => ({
        ...resource,
        requireSessionDurationEstimate: true,
        defaultSessionDurationEstimateMinutes: 60,
      }));
      return laserPage;
    },
    run: (page, { t }) => button(page, t('Ressource verwenden', 'Start Using Resource')).click(),
    clip: '[role=dialog]',
    padding: 0,
  },
  { name: 'end-user-session-running', ...member, path: laserPage, run: runningSession },
  {
    name: 'end-user-supervision',
    ...newcomer,
    path: '/resources/4',
    run: async (page, { t }) => {
      await button(page, t('Ressource verwenden', 'Start Using Resource')).click();
      await page.getByText('Clara Vogt').last().waitFor();
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  {
    name: 'end-user-report-problem',
    ...member,
    path: laserPage,
    run: async (page, { t }) => {
      await button(page, t('Problem melden', 'Report a problem')).click();
      await page.getByRole('dialog').getByRole('textbox').fill(t('Die Linse ist verschmutzt.', 'The lens is dirty.'));
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  // Messages and notifications
  {
    name: 'end-user-messages',
    as: 'member',
    path: '/messages',
    run: async (page) => {
      await page.locator('[data-cy^=conversation-item]').first().click();
      await page.getByText('240 °C / 80 °C 👍').last().waitFor();
    },
  },
  { name: 'end-user-notifications', ...member, path: '/dashboard', run: openNotifications },
  {
    name: 'end-user-notification-settings',
    as: 'member',
    path: '/account',
    run: async (page, { t }) => {
      await page.setViewportSize({ width: 1280, height: 1100 });
      await page
        .getByRole('button', { name: t(/^Benachrichtigungen Auswählen/, /^Notifications Choose/) })
        .first()
        .click();
    },
    clip: '[data-testid=notification-group-general]',
  },
  // Account
  {
    name: 'end-user-account',
    as: 'member',
    path: '/account',
    run: async (page, context) => {
      await page.setViewportSize({ width: 1280, height: 1130 });
      await until(['Konto löschen', 'Delete account'], ['Zahlungen', 'Billing'])(page, context);
    },
  },
  {
    name: 'end-user-passkey',
    ...member,
    path: '/account?section=passkeys',
    run: async (page, { t }) => {
      await until(['Aktuelles Passwort', 'Current password'])(page, { t });
      await page.getByPlaceholder('MacBook Touch ID').fill(t('Mein Smartphone', 'My phone'));
      const add = button(page, t('Passkey hinzufügen', 'Add a passkey'));
      await add.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    },
  },
  // Phone
  {
    name: 'end-user-more-menu',
    ...member,
    path: '/dashboard',
    run: async (page, { t }) => {
      await button(page, t('Mehr', 'More')).click();
      await page.getByText(t('Abmelden', 'Logout')).first().waitFor();
    },
  },
  {
    name: 'end-user-install-card',
    ...member,
    path: onIphone,
    run: until(['Attraccess installieren', 'Install Attraccess'], ['Epilog Fusion Laser']),
  },
];
