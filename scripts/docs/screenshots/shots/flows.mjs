// Flows & automation: the list, simple mode, the editor and its dialogs. Needs demo-data/flows.mjs.
// Entering edit mode pauses the flow of the demo for as long as the page is open. No shot saves a flow; the
// tests start by writing the variable "power" of the drill, and that flow switches nothing.
const cy = (name) => `[data-cy="${name}"]`;
const DRILL = 'Bosch PBD 40';
const TEST_FLOW = 'Too much power · Zu viel Leistung';
const SAW = 'Festool Kapex KS 120';

const get = async (page, url) => {
  const response = await page.request.get(`/api${url}`);
  if (!response.ok()) throw new Error(`GET ${url}: ${response.status()}`);
  return response.json();
};
const resourceId = async (page, name) => {
  const { data } = await get(page, `/resources?search=${encodeURIComponent(name)}`);
  return data.find((resource) => resource.name === name).id;
};
const flowsOf = (name) => async (page) => `/resources/${await resourceId(page, name)}/flows`;
const flowOf = (resource, flow) => async (page) => {
  const url = await flowsOf(resource)(page);
  return `${url}/${(await get(page, url)).find(({ name }) => name === flow).id}`;
};

/** A click only selects a node, a double click opens it. */
const openNode = async (page, title) => {
  await nodeNamed(page, title).getByText(title).dblclick();
  await page.locator(cy('node-editor-settings')).waitFor();
};

/** The summaries on the nodes are filled in: neither loading nor "the device cannot be asked now" of a busy server. */
const summariesReady = (page, timeout) =>
  page.waitForFunction(
    () => !/Loading summary|wird geladen|cannot be asked now|antwortet gerade nicht/.test(document.body.innerText),
    null,
    { timeout },
  );
const canvasReady = async (page) => {
  await page.locator('.react-flow__node').first().waitFor();
  if (await summariesReady(page, 15000).catch(() => null)) return;
  await page.reload();
  await page.locator('.react-flow__node').first().waitFor();
  await summariesReady(page, 30000);
};
const listReady = (page) => page.getByRole('row').nth(1).waitFor();
const edit = async (page) => {
  await page.locator(cy('flow-edit-start')).click();
  await page.locator(cy('flow-edit-stop')).waitFor();
};
const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const nodeNamed = (page, title) => page.locator('.react-flow__node').filter({ hasText: title }).first();

/**
 * Runs the harmless flow of the drill as a test: 1820 W is above its limit of 1500 W. The test takes the first change,
 * so the variable goes back to a low value before it starts. Only one page at a time tests: they share the variable.
 */
let testing = Promise.resolve();
const test = async (page) => {
  const before = testing;
  testing = new Promise((resolve) => page.once('close', resolve));
  await before;
  await canvasReady(page);
  await edit(page);
  const [, resource, flow] = /resources\/(\d+)\/flows\/(\d+)/.exec(page.url());
  const setPower = async (value) => {
    const response = await page.request.put(`/api/resources/${resource}/flows/${flow}/variables/resource/power`, {
      data: { value },
      headers: { Origin: new URL(page.url()).origin },
    });
    if (!response.ok()) throw new Error(`Writing the variable failed: ${response.status()}`);
  };
  await setPower(640);
  await page.locator(cy('flow-test-start')).click();
  await page.locator(cy('flow-test-waiting')).waitFor();
  await setPower(1820);
  await page.locator(cy('flow-test-result')).first().waitFor();
  // Set variables is the last node.
  await page.locator('.react-flow__node').locator(cy('flow-node-test-completed')).nth(4).waitFor();
};

const editor = { clip: cy('resource-flow-editor'), viewport: 'wide', padding: 8 };

const shots = [
  { name: 'flows-list', path: flowsOf(DRILL), run: listReady, clip: cy('resource-flows-page') },
  { ...editor, name: 'flows-editor', path: flowOf(DRILL, 'Power · Strom'), run: canvasReady },
  {
    name: 'flows-simple-mode',
    path: flowOf(SAW, 'Power · Strom'),
    clip: cy('resource-flow-editor'),
    padding: 8,
    run: async (page) => {
      await page.locator(cy('simple-flow-device')).first().waitFor();
      await edit(page);
    },
  },
  {
    ...editor,
    name: 'flows-node-catalog',
    path: flowOf(DRILL, 'Power · Strom'),
    run: async (page) => {
      await canvasReady(page);
      await edit(page);
      await summariesReady(page, 30000);
    },
  },
  {
    name: 'flows-node-settings',
    path: flowOf(DRILL, 'Power · Strom'),
    viewport: 'wide',
    run: async (page, { t }) => {
      await canvasReady(page);
      await openNode(page, t('Gerät steuern', 'Control device'));
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  { ...editor, name: 'flows-test', path: flowOf(DRILL, TEST_FLOW), run: test },
  {
    name: 'flows-node-data',
    path: flowOf(DRILL, TEST_FLOW),
    viewport: 'wide',
    run: async (page, { t }) => {
      await test(page);
      await openNode(page, t('Payload setzen', 'Set payload'));
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  {
    name: 'flows-logs',
    path: flowOf(DRILL, TEST_FLOW),
    viewport: 'wide',
    run: async (page, { t }) => {
      await test(page);
      await button(page, t('Flow-Logs', 'Flow logs')).click();
      await page.locator('[role=dialog]').waitFor();
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  {
    name: 'flows-recipe-extraction',
    path: flowOf(DRILL, 'Extraction · Absaugung'),
    viewport: 'wide',
    run: canvasReady,
    clip: '.react-flow',
    padding: 8,
  },
  {
    name: 'flows-variables',
    path: flowOf(DRILL, TEST_FLOW),
    run: async (page, { t }) => {
      await canvasReady(page);
      await button(page, t('Variablen', 'Variables')).click();
      await page.locator('[role=dialog]').getByText('power_limit').waitFor();
    },
    clip: '[role=dialog]',
    padding: 0,
  },
  { name: 'flows-global-list', path: '/devices/flows', run: listReady, clip: cy('global-flows-page') },
  { ...editor, name: 'flows-metering', path: flowOf(SAW, 'Energy · Energie'), run: canvasReady },
];

/** The language saved in the account beats the one of the browser, so the pictures get an account in their language. */
const inLanguage = (path) => async (page) => {
  const locale = await page.evaluate(() => navigator.language.slice(0, 2));
  await page.route(/\/api\/users\/me(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), locale } });
  });
  return typeof path === 'function' ? path(page) : path;
};

export default shots.map((shot) => ({ ...shot, path: inLanguage(shot.path) }));
